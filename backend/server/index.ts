import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import path from 'path'
import fs from 'fs'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import * as XLSX from 'xlsx'
import { PrismaClient, Prisma } from '@prisma/client'
import swaggerUi from 'swagger-ui-express'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { swaggerDocument } from './swagger.js'
import { calcularPuntualidad } from './puntualidad.js'
import { decodificarFotoJpeg } from './imagenes.js'
import {
  ErrorServicioFacial,
  reconocerRostro,
  registrarFotoBiometrica,
  type ConfigServicioFacial,
} from './servicioFacial.js'
import {
  ContadorCapturas,
  emitirTokenEnrolamiento,
  esPayloadDeSesionAdmin,
  verificarTokenEnrolamiento,
  type DatosEnrolamiento,
} from './tokensEnrolamiento.js'
import {
  PASSWORD_REGLA,
  clasificarIdentificadorLogin,
  codigoCoincide,
  generarPasswordTemporal,
  passwordSegura,
  transicionEstado,
  validarEmailAdmin,
  validarMotivo,
  validarNombreCompleto,
  validarNumeroEmpleado,
  type EstadoEmpleado,
} from './validaciones.js'
import {
  getTodayDate,
  horaLocalMexico,
  horaString,
  fechaString,
  parseLocalDate,
  primerDiaMes,
  ultimoDiaMes,
  partesLocales,
} from './fechas.js'

const app = express()
const prisma = new PrismaClient()
// Configurable para levantar instancias de prueba sin detener la principal
const PORT = Number(process.env.PORT) || 3001
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(SERVER_DIR, '../..')

const ES_PRODUCCION = process.env.NODE_ENV === 'production'

/** En producción una configuración insegura detiene el arranque; en desarrollo solo avisa. */
function configuracionInsegura(mensaje: string, { siempre = false } = {}) {
  if (ES_PRODUCCION || siempre) {
    console.error(`ERROR de configuración: ${mensaje}`)
    process.exit(1)
  }
  console.warn(`AVISO de configuración: ${mensaje}`)
}

// JWT_SECRET es obligatoria (y larga en producción)
const JWT_SECRET = process.env.JWT_SECRET ?? ''
if (!JWT_SECRET) configuracionInsegura('no se encontró la variable de entorno JWT_SECRET.', { siempre: true })
else if (JWT_SECRET.length < 32) configuracionInsegura('JWT_SECRET debe tener al menos 32 caracteres aleatorios.')

// Código institucional para registrar administradores: SOLO en el servidor, sin valor por defecto.
const CODIGO_REGISTRO_ADMIN = (process.env.ADMIN_REGISTRO_CODIGO || '').trim()
if (!CODIGO_REGISTRO_ADMIN) {
  configuracionInsegura('ADMIN_REGISTRO_CODIGO no está definido: el registro de administradores queda deshabilitado.')
} else if (CODIGO_REGISTRO_ADMIN.length < 12) {
  configuracionInsegura('ADMIN_REGISTRO_CODIGO debe tener al menos 12 caracteres.')
}

// Microservicio facial: solo Express le habla, con clave interna compartida
const SERVICIO_FACIAL: ConfigServicioFacial = {
  baseUrl: (process.env.AIFA_FACIAL_URL || 'http://127.0.0.1:8000').trim(),
  apiKey: (process.env.AIFA_FACIAL_API_KEY || '').trim(),
}
if (!SERVICIO_FACIAL.apiKey) {
  configuracionInsegura('AIFA_FACIAL_API_KEY no está definida: el reconocimiento y el registro facial no estarán disponibles.')
} else if (SERVICIO_FACIAL.apiKey.length < 32) {
  configuracionInsegura('AIFA_FACIAL_API_KEY debe tener al menos 32 caracteres aleatorios.')
}

// Directorio PRIVADO de evidencias (no se sirve como estático; ver GET /api/asistencias/:id/fotografia)
const UPLOADS_ROOT = path.resolve(process.env.UPLOADS_DIR || path.join(PROJECT_ROOT, 'uploads'))
const UPLOADS_DIR = path.join(UPLOADS_ROOT, 'asistencias')
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true })

// IP real del cliente detrás de Nginx / balanceador de AWS (auditoría y bloqueo de intentos)
const TRUST_PROXY = process.env.TRUST_PROXY ?? '1'
app.set('trust proxy', /^\d+$/.test(TRUST_PROXY) ? Number(TRUST_PROXY) : TRUST_PROXY === 'true' ? true : TRUST_PROXY === 'false' ? false : TRUST_PROXY)
app.disable('x-powered-by')

// CORS restringido: los frontends usan el mismo origen (proxy /api), esto solo cubre orígenes explícitos
const ORIGENES_PERMITIDOS = (
  process.env.CORS_ORIGINS ||
  (ES_PRODUCCION
    ? ''
    : 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,' +
      'http://localhost:4173,http://127.0.0.1:4173,http://localhost:4174,http://127.0.0.1:4174,' +
      'https://localhost:5173,https://localhost:5174,https://localhost:4173,https://localhost:4174')
)
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean)
app.use(cors({ origin: ORIGENES_PERMITIDOS, credentials: false }))
// Fotos JPEG ≤ 2 MB en base64 (~2.7 MB) + margen
app.use(express.json({ limit: '4mb' }))

// Swagger UI: solo fuera de producción
if (!ES_PRODUCCION) {
  app.get('/', (_req, res) => res.redirect('/api/docs'))
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument))
  app.get('/docs', (_req, res) => res.redirect('/api/docs'))
  app.get('/api/docs.json', (_req, res) => res.json(swaggerDocument))
}

// ============================================================
// TIPOS Y CONSTANTES
// ============================================================

const SECUENCIA = ['ENTRADA', 'SALIDA_A_COMER', 'REGRESO_DE_COMIDA', 'SALIDA'] as const
type TipoAsistencia = (typeof SECUENCIA)[number]

type ClientePrisma = PrismaClient | Prisma.TransactionClient

class HttpError extends Error {
  status: number
  body: { mensaje: string }
  constructor(status: number, body: { mensaje: string }) {
    super(body.mensaje)
    this.name = 'HttpError'
    this.status = status
    this.body = body
  }
}

function determinarSiguienteEvento(eventosHoy: string[]): TipoAsistencia | 'JORNADA_COMPLETADA' {
  if (eventosHoy.length === 0) return 'ENTRADA'
  if (eventosHoy.length === 1) return 'SALIDA_A_COMER'
  if (eventosHoy.length === 2) return 'REGRESO_DE_COMIDA'
  if (eventosHoy.length === 3) return 'SALIDA'
  return 'JORNADA_COMPLETADA'
}

function isValidPrefix(tipos: string[]): boolean {
  if (tipos.length === 0) return true
  if (tipos.length > SECUENCIA.length) return false
  for (let i = 0; i < tipos.length; i++) {
    if (tipos[i] !== SECUENCIA[i]) return false
  }
  return new Set(tipos).size === tipos.length
}

// ============================================================
// VALIDACIONES COMPARTIDAS
// ============================================================

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const esUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)

// Valida sedeId/areaId/turnoId: deben ser UUID y existir en su catálogo.
// Devuelve un mensaje de error o null si todo es válido. Los valores vacíos/null se permiten.
async function validarCatalogos(ids: { sedeId?: string | null; areaId?: string | null; turnoId?: string | null }) {
  const checks: [string, string | null | undefined, (id: string) => Promise<unknown>][] = [
    ['Sede', ids.sedeId, (id) => prisma.catSede.findUnique({ where: { id } })],
    ['Área', ids.areaId, (id) => prisma.catArea.findUnique({ where: { id } })],
    ['Turno', ids.turnoId, (id) => prisma.catTurno.findUnique({ where: { id } })],
  ]
  for (const [nombre, valor, buscar] of checks) {
    if (valor === undefined || valor === null || valor === '') continue
    if (!esUuid(valor) || !(await buscar(valor))) return `${nombre} no válida o inexistente.`
  }
  return null
}

/** Limitador simple en memoria por clave (IP). Para varias réplicas usar Redis o la BD. */
function crearLimitador(max: number, ventanaMs: number) {
  const intentos = new Map<string, { count: number; desde: number }>()
  return {
    excedido(clave: string): number {
      const f = intentos.get(clave)
      if (!f) return 0
      const restante = f.desde + ventanaMs - Date.now()
      if (restante <= 0) {
        intentos.delete(clave)
        return 0
      }
      return f.count >= max ? restante : 0
    },
    registrar(clave: string) {
      const f = intentos.get(clave)
      if (!f || f.desde + ventanaMs < Date.now()) intentos.set(clave, { count: 1, desde: Date.now() })
      else f.count++
    },
  }
}

// Intentos de registro con código institucional (fuerza bruta del código)
const limiteRegistroAdmin = crearLimitador(10, 15 * 60 * 1000)
// Marcajes del Kiosco por IP (cada uno ejecuta reconocimiento facial)
const limiteMarcaje = crearLimitador(Math.max(1, Number(process.env.MARCAJE_MAX_POR_MINUTO) || 30), 60 * 1000)
// Capturas por token de enrolamiento
const capturasEnrolamiento = new ContadorCapturas()

// Intervalo mínimo entre dos registros de asistencia del mismo empleado (evita doble toque).
const INTERVALO_MIN_ASISTENCIA_SEG = Math.max(0, Number(process.env.ASISTENCIA_INTERVALO_MIN_SEG ?? 60) || 0)
// Empleados con un registro de asistencia en curso (evita carreras dentro del proceso).
const asistenciasEnProceso = new Set<string>()

// Límite de intentos fallidos de login por IP + usuario.
const LOGIN_MAX_FALLOS = 5
const LOGIN_VENTANA_MS = 15 * 60 * 1000
const fallosLogin = new Map<string, { count: number; desde: number }>()
function loginBloqueado(clave: string): number {
  const f = fallosLogin.get(clave)
  if (!f) return 0
  const restante = f.desde + LOGIN_VENTANA_MS - Date.now()
  if (restante <= 0) { fallosLogin.delete(clave); return 0 }
  return f.count >= LOGIN_MAX_FALLOS ? restante : 0
}
function registrarFalloLogin(clave: string) {
  const f = fallosLogin.get(clave)
  if (!f || f.desde + LOGIN_VENTANA_MS < Date.now()) fallosLogin.set(clave, { count: 1, desde: Date.now() })
  else f.count++
}

// ============================================================
// MIDDLEWARE DE AUTENTICACIÓN
// ============================================================

/**
 * Valida el JWT y, además, que la cuenta siga existiendo y activa en la BD
 * (un admin desactivado o eliminado pierde el acceso aunque su token no haya
 * expirado). Si la cuenta tiene un cambio de contraseña pendiente, solo puede
 * usar las rutas marcadas con `permitirCambioPendiente`.
 */
function crearAutenticacion({ permitirCambioPendiente = false } = {}) {
  return async (req: any, res: any, next: any) => {
    const header = req.headers.authorization || ''
    const token = header.startsWith('Bearer ') ? header.slice(7) : null
    if (!token) return res.status(401).json({ mensaje: 'No autenticado.' })
    let payload: any
    try {
      payload = jwt.verify(token, JWT_SECRET)
    } catch {
      return res.status(401).json({ mensaje: 'Sesión no válida.' })
    }
    try {
      // Un token de enrolamiento (u otro con `tipo`/`aud`) nunca es sesión de admin
      const admin = esPayloadDeSesionAdmin(payload)
        ? await prisma.administrador.findUnique({
            where: { id: payload.id },
            select: { id: true, username: true, rol: true, activo: true, debeCambiarPassword: true },
          })
        : null
      if (!admin || !admin.activo) {
        return res.status(401).json({ mensaje: 'Sesión no válida: la cuenta no existe o está desactivada.' })
      }
      if (admin.debeCambiarPassword && !permitirCambioPendiente) {
        return res.status(403).json({
          mensaje: 'Debe cambiar su contraseña temporal antes de continuar.',
          codigo: 'DEBE_CAMBIAR_PASSWORD',
        })
      }
      // Rol leído de la BD (no del token) por si cambió después de emitirlo
      ;(req as any).admin = { id: admin.id, usuario: admin.username, rol: admin.rol }
      next()
    } catch (error) {
      console.error('[autenticarAdmin] error:', error)
      return res.status(500).json({ mensaje: 'Error interno al validar la sesión.' })
    }
  }
}

const autenticarAdmin = crearAutenticacion()
const autenticarAdminConCambioPendiente = crearAutenticacion({ permitirCambioPendiente: true })

function requerirRol(rol: 'SUPERADMIN' | 'ADMIN') {
  return (req: any, res: any, next: any) => {
    if ((req as any).admin?.rol !== rol) {
      return res.status(403).json({ mensaje: 'No tiene permisos para realizar esta acción.' })
    }
    next()
  }
}

// Perfil de administrador expuesto a la UI (nunca incluye el hash)
const SELECT_PERFIL_ADMIN = {
  id: true,
  username: true,
  nombre: true,
  email: true,
  rol: true,
  activo: true,
  debeCambiarPassword: true,
  ultimoAcceso: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.AdministradorSelect

// ============================================================
// HELPER: registrar en auditoria_logs
// ============================================================

async function registrarAuditoria(params: {
  administradorId?: string | null
  accion: string
  entidadAfectada: string
  referenciaId?: string | null
  detalle?: object | null
  ipOrigen?: string | null
}) {
  try {
    await prisma.auditoriaLog.create({
      data: {
        administradorId: params.administradorId ?? null,
        accion: params.accion,
        entidadAfectada: params.entidadAfectada,
        referenciaId: params.referenciaId ?? null,
        detalle: params.detalle ?? undefined,
        ipOrigen: params.ipOrigen ?? null,
      },
    })
  } catch (e) {
    console.error('[auditoria] error al registrar:', e)
  }
}

// ============================================================
// HELPER: cambiar estado de empleado
// ============================================================

// Relaciones de catálogo que el frontend necesita para mostrar al empleado
const INCLUDE_CATALOGOS = {
  sede: { select: { id: true, nombre: true } },
  area: { select: { id: true, nombre: true } },
  turno: { select: { id: true, nombre: true } },
} satisfies Prisma.EmpleadoInclude

async function cambiarEstadoEmpleado(
  numero: string,
  estado: string,
  motivo: unknown,
  db: ClientePrisma = prisma,
) {
  const est = estado.trim().toUpperCase()
  if (est !== 'ACTIVO' && est !== 'INACTIVO') {
    return { status: 400, body: { mensaje: 'Estado debe ser ACTIVO o INACTIVO.' } } as const
  }
  try {
    const existente = await db.empleado.findUnique({ where: { numeroEmpleado: numero }, include: INCLUDE_CATALOGOS })
    if (!existente) {
      return { status: 404, body: { mensaje: 'Empleado no encontrado.' } } as const
    }
    const transicion = transicionEstado(existente.estado as EstadoEmpleado, est, motivo)
    if (!transicion.ok) return { status: 400, body: { mensaje: transicion.mensaje } } as const
    if (existente.estado === est && Object.keys(transicion.datos).length === 0) {
      return { status: 200, body: existente, sinCambios: true } as const
    }
    const actualizado = await db.empleado.update({
      where: { numeroEmpleado: numero },
      data: { estado: est, ...transicion.datos },
      include: INCLUDE_CATALOGOS,
    })
    return { status: 200, body: actualizado, sinCambios: false } as const
  } catch (error) {
    console.error('[cambiarEstadoEmpleado] error:', error)
    return { status: 500, body: { mensaje: 'Error interno al cambiar estado.' } } as const
  }
}

// ============================================================
// HELPER: enriquecer empleado con nombre de sede/área/turno
// ============================================================

async function enriquecerEmpleado(e: any) {
  const [sede, area, turno] = await Promise.all([
    e.sedeId ? prisma.catSede.findUnique({ where: { id: e.sedeId }, select: { id: true, nombre: true } }) : null,
    e.areaId ? prisma.catArea.findUnique({ where: { id: e.areaId }, select: { id: true, nombre: true } }) : null,
    e.turnoId ? prisma.catTurno.findUnique({ where: { id: e.turnoId }, select: { id: true, nombre: true } }) : null,
  ])
  return { ...e, sede, area, turno }
}

// ============================================================
// 1. CATÁLOGOS
// ============================================================

// GET /api/catalogos/sedes
app.get('/api/catalogos/sedes', autenticarAdmin, async (_req, res) => {
  try {
    const sedes = await prisma.catSede.findMany({
      where: { activa: true },
      orderBy: { nombre: 'asc' },
      select: { id: true, nombre: true, descripcion: true },
    })
    return res.json(sedes)
  } catch (error) {
    console.error('[GET /api/catalogos/sedes] error:', error)
    return res.status(500).json({ mensaje: 'Error al listar sedes.' })
  }
})

// GET /api/catalogos/areas
app.get('/api/catalogos/areas', autenticarAdmin, async (_req, res) => {
  try {
    const areas = await prisma.catArea.findMany({
      where: { activa: true },
      orderBy: { nombre: 'asc' },
      select: { id: true, nombre: true, descripcion: true },
    })
    return res.json(areas)
  } catch (error) {
    console.error('[GET /api/catalogos/areas] error:', error)
    return res.status(500).json({ mensaje: 'Error al listar áreas.' })
  }
})

// GET /api/catalogos/turnos
app.get('/api/catalogos/turnos', autenticarAdmin, async (_req, res) => {
  try {
    const turnos = await prisma.catTurno.findMany({
      where: { activo: true },
      orderBy: { nombre: 'asc' },
      select: { id: true, nombre: true, horaEntrada: true, horaSalida: true, toleranciaMinutos: true },
    })
    return res.json(turnos)
  } catch (error) {
    console.error('[GET /api/catalogos/turnos] error:', error)
    return res.status(500).json({ mensaje: 'Error al listar turnos.' })
  }
})

// ============================================================
// 2. EMPLEADOS
// ============================================================

// GET /api/empleados/:numero
app.get('/api/empleados/:numero', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })

  try {
    const empleado = await prisma.empleado.findUnique({
      where: { numeroEmpleado: numero },
      include: {
        sede: { select: { id: true, nombre: true } },
        area: { select: { id: true, nombre: true } },
        turno: { select: { id: true, nombre: true } },
      },
    })
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })
    return res.json(empleado)
  } catch (error) {
    console.error('[GET /api/empleados/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar empleado.' })
  }
})

// GET /api/empleados
app.get('/api/empleados', autenticarAdmin, async (req, res) => {
  try {
    const q = ((req.query.q as string) || '').trim()
    const where: any = q
      ? {
          OR: [
            { numeroEmpleado: { contains: q, mode: 'insensitive' } },
            { nombreCompleto: { contains: q, mode: 'insensitive' } },
          ],
        }
      : {}
    const empleados = await prisma.empleado.findMany({
      where,
      orderBy: { numeroEmpleado: 'asc' },
      include: {
        sede: { select: { id: true, nombre: true } },
        area: { select: { id: true, nombre: true } },
        turno: { select: { id: true, nombre: true } },
      },
    })
    return res.json(empleados)
  } catch (error) {
    console.error('[GET /api/empleados] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al listar empleados.' })
  }
})

// POST /api/empleados
app.post('/api/empleados', autenticarAdmin, async (req, res) => {
  const { numeroEmpleado, nombreCompleto, sedeId, areaId, turnoId, estado, motivoBaja } = req.body as {
    numeroEmpleado?: string
    nombreCompleto?: string
    sedeId?: string
    areaId?: string
    turnoId?: string
    estado?: string
    motivoBaja?: string
  }

  const numeroValido = validarNumeroEmpleado(numeroEmpleado)
  if (!numeroValido.ok) return res.status(400).json({ mensaje: numeroValido.mensaje })
  const nombreValido = validarNombreCompleto(nombreCompleto)
  if (!nombreValido.ok) return res.status(400).json({ mensaje: nombreValido.mensaje })
  const numero = numeroValido.valor
  const nombre = nombreValido.valor
  const est = (estado || 'ACTIVO').trim().toUpperCase()

  if (est !== 'ACTIVO' && est !== 'INACTIVO') {
    return res.status(400).json({ mensaje: 'Estado debe ser ACTIVO o INACTIVO.' })
  }
  // Un alta como INACTIVO también registra fecha y motivo de baja
  const transicion = transicionEstado(null, est, motivoBaja)
  if (!transicion.ok) return res.status(400).json({ mensaje: transicion.mensaje })

  try {
    const errorCatalogo = await validarCatalogos({ sedeId, areaId, turnoId })
    if (errorCatalogo) return res.status(400).json({ mensaje: errorCatalogo })

    const nuevo = await prisma.empleado.create({
      data: {
        numeroEmpleado: numero,
        nombreCompleto: nombre,
        sedeId: sedeId || null,
        areaId: areaId || null,
        turnoId: turnoId || null,
        estado: est,
        ...transicion.datos,
      },
      include: INCLUDE_CATALOGOS,
    })
    const adminId = (req as any).admin?.id || null
    await registrarAuditoria({
      administradorId: adminId,
      accion: 'CREAR_EMPLEADO',
      entidadAfectada: 'empleados',
      referenciaId: numero,
      detalle: { nombreCompleto: nombre, estado: est, motivoBaja: transicion.datos.motivoBaja ?? undefined },
      ipOrigen: req.ip,
    })
    return res.status(201).json(nuevo)
  } catch (error: any) {
    if (error?.code === 'P2002') return res.status(409).json({ mensaje: 'El número de empleado ya existe.' })
    console.error('[POST /api/empleados] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al crear empleado.' })
  }
})

// PUT /api/empleados/:numero
app.put('/api/empleados/:numero', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  const { nombreCompleto, sedeId, areaId, turnoId, estado, motivoBaja } = req.body as {
    nombreCompleto?: string
    sedeId?: string | null
    areaId?: string | null
    turnoId?: string | null
    estado?: string
    motivoBaja?: string
  }

  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })

  const updates: any = {}
  if (nombreCompleto !== undefined) {
    const nombreValido = validarNombreCompleto(nombreCompleto)
    if (!nombreValido.ok) return res.status(400).json({ mensaje: nombreValido.mensaje })
    updates.nombreCompleto = nombreValido.valor
  }
  if (sedeId !== undefined) updates.sedeId = sedeId || null
  if (areaId !== undefined) updates.areaId = areaId || null
  if (turnoId !== undefined) updates.turnoId = turnoId || null
  if (estado !== undefined) {
    const est = estado.trim().toUpperCase()
    if (est !== 'ACTIVO' && est !== 'INACTIVO')
      return res.status(400).json({ mensaje: 'Estado debe ser ACTIVO o INACTIVO.' })
    updates.estado = est
  }

  if (Object.keys(updates).length === 0)
    return res.status(400).json({ mensaje: 'No hay campos para actualizar.' })

  try {
    const existente = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!existente) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })

    const errorCatalogo = await validarCatalogos(updates)
    if (errorCatalogo) return res.status(400).json({ mensaje: errorCatalogo })

    // Fecha/motivo de baja coherentes con el estado resultante
    const estadoFinal = (updates.estado ?? existente.estado) as EstadoEmpleado
    if (updates.estado !== undefined || motivoBaja !== undefined) {
      const transicion = transicionEstado(existente.estado as EstadoEmpleado, estadoFinal, motivoBaja)
      if (!transicion.ok) return res.status(400).json({ mensaje: transicion.mensaje })
      Object.assign(updates, transicion.datos)
    }

    const actualizado = await prisma.empleado.update({
      where: { numeroEmpleado: numero },
      data: updates,
      include: INCLUDE_CATALOGOS,
    })
    await registrarAuditoria({
      administradorId: (req as any).admin?.id,
      accion: 'EDITAR_EMPLEADO',
      entidadAfectada: 'empleados',
      referenciaId: numero,
      detalle: updates,
      ipOrigen: req.ip,
    })
    return res.json(actualizado)
  } catch (error) {
    console.error('[PUT /api/empleados/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al editar empleado.' })
  }
})

// PATCH /api/empleados/:numero/estado
app.patch('/api/empleados/:numero/estado', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  const { estado, motivo } = req.body as { estado?: string; motivo?: string }
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })
  if (!estado) return res.status(400).json({ mensaje: 'Estado requerido.' })

  const r = await cambiarEstadoEmpleado(numero, estado, motivo)
  if (r.status === 200 && !r.sinCambios) {
    const activo = estado.trim().toUpperCase() === 'ACTIVO'
    await registrarAuditoria({
      administradorId: (req as any).admin?.id,
      accion: activo ? 'ACTIVAR_EMPLEADO' : 'DESACTIVAR_EMPLEADO',
      entidadAfectada: 'empleados',
      referenciaId: numero,
      detalle: activo ? undefined : { motivo: (r.body as any).motivoBaja },
      ipOrigen: req.ip,
    })
  }
  return res.status(r.status).json(r.body)
})

// GET /api/empleados-activos (protegido; el Kiosco ya no consulta el padrón)
app.get('/api/empleados-activos', autenticarAdmin, async (_req, res) => {
  try {
    const empleados = await prisma.empleado.findMany({
      where: { estado: 'ACTIVO' },
      orderBy: { numeroEmpleado: 'asc' },
      include: {
        sede: { select: { id: true, nombre: true } },
        area: { select: { id: true, nombre: true } },
        turno: { select: { id: true, nombre: true } },
      },
    })
    return res.json(empleados)
  } catch (error) {
    console.error('[GET /api/empleados-activos] error:', error)
    return res.status(500).json({ mensaje: 'Error al listar empleados activos.' })
  }
})

// DELETE /api/empleados/:numero
app.delete('/api/empleados/:numero', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })
  const motivoValido = validarMotivo((req.body as { motivo?: unknown } | undefined)?.motivo)
  if (!motivoValido.ok) return res.status(400).json({ mensaje: motivoValido.mensaje })
  const motivo = motivoValido.valor

  try {
    const emp = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!emp) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })

    const tieneAsistencias = await prisma.asistencia.count({ where: { numeroEmpleado: numero } })
    if (tieneAsistencias > 0) {
      // Con historial no se borra: baja lógica con fecha y motivo
      const transicion = transicionEstado(emp.estado as EstadoEmpleado, 'INACTIVO', motivo)
      if (!transicion.ok) return res.status(400).json({ mensaje: transicion.mensaje })
      const desactivado = await prisma.empleado.update({
        where: { numeroEmpleado: numero },
        data: {
          estado: 'INACTIVO',
          ...transicion.datos,
          // Si ya estaba inactivo sin fecha registrada (datos previos a v1.1), se fecha ahora
          ...(emp.fechaBaja ? {} : { fechaBaja: new Date() }),
        },
        include: INCLUDE_CATALOGOS,
      })
      await registrarAuditoria({
        administradorId: (req as any).admin?.id,
        accion: 'BAJA_LOGICA_EMPLEADO',
        entidadAfectada: 'empleados',
        referenciaId: numero,
        detalle: { motivo, asistencias: tieneAsistencias },
        ipOrigen: req.ip,
      })
      return res.json({
        mensaje: 'El empleado tiene historial de asistencias: se realizó baja lógica (INACTIVO) y su historial se conserva.',
        tipo: 'BAJA_LOGICA',
        empleado: desactivado,
      })
    }

    await prisma.empleado.delete({ where: { numeroEmpleado: numero } })
    await registrarAuditoria({
      administradorId: (req as any).admin?.id,
      accion: 'ELIMINAR_EMPLEADO',
      entidadAfectada: 'empleados',
      referenciaId: numero,
      detalle: { motivo, nombreCompleto: emp.nombreCompleto },
      ipOrigen: req.ip,
    })
    return res.json({ mensaje: 'Empleado eliminado del padrón correctamente.', tipo: 'ELIMINADO' })
  } catch (error) {
    console.error('[DELETE /api/empleados/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error al eliminar empleado.' })
  }
})

// ============================================================
// 3. IMPORTACIÓN MASIVA (CargaMasiva)
// ============================================================

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok =
      file.originalname.toLowerCase().endsWith('.xlsx') ||
      file.originalname.toLowerCase().endsWith('.xls')
    if (ok || file.mimetype.includes('spreadsheet') || file.mimetype === 'application/octet-stream')
      cb(null, true)
    else cb(new Error('Formato no válido. Solo .xlsx y .xls'))
  },
})

app.post('/api/empleados/importar', autenticarAdmin, (req, res, next) => {
  upload.single('file')(req as any, res as any, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE')
        return res.status(400).json({ mensaje: 'Archivo demasiado grande. Máximo 5 MB.' })
      return res.status(400).json({ mensaje: err.message || 'Error al subir archivo.' })
    }
    next()
  })
}, async (req: any, res) => {
  try {
    const file = req.file as Express.Multer.File | undefined
    if (!file) return res.status(400).json({ mensaje: 'Debe seleccionar un archivo Excel.' })

    let workbook: XLSX.WorkBook
    try {
      workbook = XLSX.read(file.buffer, { type: 'buffer' })
    } catch {
      return res.status(400).json({ mensaje: 'Archivo Excel no válido.' })
    }

    const sheetName = workbook.SheetNames[0]
    if (!sheetName) return res.status(400).json({ mensaje: 'Excel vacío.' })
    const sheet = workbook.Sheets[sheetName]
    const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false })

    if (rows.length <= 1) return res.status(400).json({ mensaje: 'Excel vacío. Solo contiene cabecera o está vacío.' })

    const header = (rows[0] as any[]).map((h) => String(h).trim())
    const norm = (s: string) =>
      s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
    const headersNorm = header.map(norm)

    const idxNumero = headersNorm.findIndex((h) => h === 'numero de empleado')
    const idxNombre = headersNorm.findIndex((h) => h === 'nombre completo' || h === 'nombre')
    const idxSede = headersNorm.findIndex((h) => h === 'sede')
    const idxArea = headersNorm.findIndex((h) => h === 'area')
    const idxTurno = headersNorm.findIndex((h) => h === 'turno')
    const idxEstado = headersNorm.findIndex((h) => h === 'estado' || h === 'estado (activo/inactivo)')

    if (idxNumero === -1) return res.status(400).json({ mensaje: 'Falta columna: Número de empleado.' })
    if (idxNombre === -1) return res.status(400).json({ mensaje: 'Falta columna: Nombre completo.' })

    // Pre-cargar catálogos para resolver IDs
    const [todasSedes, todasAreas, todosTurnos] = await Promise.all([
      prisma.catSede.findMany({ select: { id: true, nombre: true } }),
      prisma.catArea.findMany({ select: { id: true, nombre: true } }),
      prisma.catTurno.findMany({ select: { id: true, nombre: true } }),
    ])
    const findSede = (nombre: string) =>
      todasSedes.find((s) => s.nombre.toLowerCase() === nombre.toLowerCase())?.id ?? null
    const findArea = (nombre: string) =>
      todasAreas.find((a) => a.nombre.toLowerCase() === nombre.toLowerCase())?.id ?? null
    const findTurno = (nombre: string) =>
      todosTurnos.find((t) => t.nombre.toLowerCase() === nombre.toLowerCase())?.id ?? null

    const vistos = new Set<string>()
    let creados = 0
    let actualizados = 0
    let fallidos = 0
    const errores: { fila: number; numero: string; motivo: string }[] = []
    let total = 0

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] as any[]
      if (row.every((c) => String(c).trim() === '')) continue
      total++
      const filaNum = i + 1

      const numero = String(row[idxNumero] ?? '').trim()
      const nombre = String(row[idxNombre] ?? '').trim()
      const sedeNombre = idxSede !== -1 ? String(row[idxSede] ?? '').trim() : ''
      const areaNombre = idxArea !== -1 ? String(row[idxArea] ?? '').trim() : ''
      const turnoNombre = idxTurno !== -1 ? String(row[idxTurno] ?? '').trim() : ''
      const estadoStr = idxEstado !== -1 ? String(row[idxEstado] ?? '').trim().toUpperCase() : ''

      if (!numero) { errores.push({ fila: filaNum, numero: '', motivo: 'Número vacío.' }); fallidos++; continue }
      const numeroValido = validarNumeroEmpleado(numero)
      if (!numeroValido.ok) { errores.push({ fila: filaNum, numero, motivo: numeroValido.mensaje }); fallidos++; continue }
      if (vistos.has(numero)) { errores.push({ fila: filaNum, numero, motivo: 'Número duplicado en Excel.' }); fallidos++; continue }
      vistos.add(numero)
      if (!nombre) { errores.push({ fila: filaNum, numero, motivo: 'Nombre vacío.' }); fallidos++; continue }
      const nombreValido = validarNombreCompleto(nombre)
      if (!nombreValido.ok) { errores.push({ fila: filaNum, numero, motivo: nombreValido.mensaje }); fallidos++; continue }
      if (estadoStr && estadoStr !== 'ACTIVO' && estadoStr !== 'INACTIVO') {
        errores.push({ fila: filaNum, numero, motivo: 'Estado inválido.' }); fallidos++; continue
      }

      const sedeId = sedeNombre ? findSede(sedeNombre) : null
      const areaId = areaNombre ? findArea(areaNombre) : null
      const turnoId = turnoNombre ? findTurno(turnoNombre) : null

      const noEncontrados = [
        sedeNombre && !sedeId ? `sede "${sedeNombre}"` : null,
        areaNombre && !areaId ? `área "${areaNombre}"` : null,
        turnoNombre && !turnoId ? `turno "${turnoNombre}"` : null,
      ].filter(Boolean)
      if (noEncontrados.length > 0) {
        errores.push({ fila: filaNum, numero, motivo: `No existe en catálogo: ${noEncontrados.join(', ')}.` })
        fallidos++
        continue
      }

      try {
        const existente = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
        // Las celdas vacías conservan el valor actual del empleado existente.
        const updateData: any = { nombreCompleto: nombre }
        if (sedeId) updateData.sedeId = sedeId
        if (areaId) updateData.areaId = areaId
        if (turnoId) updateData.turnoId = turnoId
        const motivoImportacion = `Baja registrada por importación masiva (${file.originalname})`.slice(0, 255)
        if (estadoStr === 'ACTIVO' || estadoStr === 'INACTIVO') {
          updateData.estado = estadoStr
          // Solo un cambio real de estado toca la baja: un INACTIVO que sigue
          // INACTIVO conserva su fecha y motivo originales.
          const t = transicionEstado((existente?.estado as EstadoEmpleado) ?? null, estadoStr, motivoImportacion)
          if (existente && t.ok && (existente.estado !== estadoStr || estadoStr === 'ACTIVO')) {
            Object.assign(updateData, t.datos)
          }
        }
        const estadoAlta: EstadoEmpleado = estadoStr === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO'
        const altaBaja = transicionEstado(null, estadoAlta, motivoImportacion)

        await prisma.empleado.upsert({
          where: { numeroEmpleado: numero },
          update: updateData,
          create: {
            numeroEmpleado: numero,
            nombreCompleto: nombre,
            sedeId,
            areaId,
            turnoId,
            estado: estadoAlta,
            ...(altaBaja.ok ? altaBaja.datos : {}),
          },
        })
        if (existente) actualizados++
        else creados++
      } catch {
        errores.push({ fila: filaNum, numero, motivo: 'Error al guardar.' })
        fallidos++
      }
    }

    if (total === 0) return res.status(400).json({ mensaje: 'Excel vacío.' })

    // Registrar en cargas_masivas
    let cargaId: string | null = null
    try {
      const adminId = (req as any).admin?.id
      const carga = await prisma.cargaMasiva.create({
        data: {
          administradorId: adminId,
          nombreArchivo: file.originalname,
          estado: 'COMPLETADA',
          totalFilas: total,
          insertados: creados,
          actualizados,
          fallidos,
          detalleErrores: errores.length > 0 ? errores : undefined,
        },
      })
      cargaId = carga.id
    } catch (e) {
      console.error('[POST /api/empleados/importar] error al registrar carga:', e)
    }

    return res.json({ total, creados, actualizados, fallidos, errores, erroresCount: errores.length, cargaId })
  } catch (error) {
    console.error('[POST /api/empleados/importar] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al importar.' })
  }
})

// ============================================================
// 4. ASISTENCIAS
// ============================================================

/** Asistencias del día (zona MX) de un empleado, en el formato de la API. */
async function asistenciasDelDia(numero: string) {
  const asistencias = await prisma.asistencia.findMany({
    where: { numeroEmpleado: numero, fecha: getTodayDate() },
    orderBy: { timestamp: 'asc' },
    select: {
      id: true,
      tipoAsistencia: true,
      estatusPuntualidad: true,
      minutosRetardo: true,
      minutosSalidaAnticipada: true,
      fecha: true,
      hora: true,
      timestamp: true,
      fotografias: { select: { id: true }, take: 1 },
    },
  })
  return asistencias.map((a) => ({
    id: a.id,
    tipo: a.tipoAsistencia,
    estatusPuntualidad: a.estatusPuntualidad,
    minutosRetardo: a.minutosRetardo,
    minutosSalidaAnticipada: a.minutosSalidaAnticipada,
    fecha: fechaString(a.fecha as Date),
    hora: horaString(a.hora as Date),
    timestamp: a.timestamp,
    fotografiaId: a.fotografias[0]?.id ?? null,
  }))
}

/** Datos mínimos del empleado que puede ver la terminal pública. */
function resumenEmpleadoKiosco(e: {
  numeroEmpleado: string
  nombreCompleto: string
  estado: string
  sede?: { id: string; nombre: string } | null
  area?: { id: string; nombre: string } | null
}) {
  return {
    numeroEmpleado: e.numeroEmpleado,
    nombreCompleto: e.nombreCompleto,
    estado: e.estado,
    sede: e.sede ? { id: e.sede.id, nombre: e.sede.nombre } : null,
    area: e.area ? { id: e.area.id, nombre: e.area.nombre } : null,
  }
}

// GET /api/asistencias/hoy/:numero (protegido)
app.get('/api/asistencias/hoy/:numero', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })
  try {
    const empleado = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })

    const hoy = getTodayDate()
    const asistencias = await prisma.asistencia.findMany({
      where: { numeroEmpleado: numero, fecha: hoy },
      orderBy: { timestamp: 'asc' },
      select: {
        id: true,
        tipoAsistencia: true,
        estatusPuntualidad: true,
        minutosRetardo: true,
        minutosSalidaAnticipada: true,
        fecha: true,
        hora: true,
        timestamp: true,
        fotografias: { select: { id: true }, take: 1 },
      },
    })

    const tipos = asistencias.map((a) => a.tipoAsistencia as string)
    const siguiente = determinarSiguienteEvento(tipos)

    const mapped = asistencias.map((a) => ({
      id: a.id,
      tipo: a.tipoAsistencia,
      estatusPuntualidad: a.estatusPuntualidad,
      minutosRetardo: a.minutosRetardo,
      minutosSalidaAnticipada: a.minutosSalidaAnticipada,
      fecha: fechaString(a.fecha as Date),
      hora: horaString(a.hora as Date),
      timestamp: a.timestamp,
      fotografiaId: a.fotografias[0]?.id ?? null,
    }))

    return res.json({ eventos: tipos, siguiente, asistencias: mapped })
  } catch (error) {
    console.error('[GET /api/asistencias/hoy/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar asistencias.' })
  }
})

// POST /api/asistencias — marcaje del Kiosco (público) AMARRADO al reconocimiento facial.
// El cliente solo envía la fotografía: el empleado lo determina el servicio facial en el
// servidor, nunca un `numeroEmpleado` enviado por el navegador. Foto en disco privado;
// fecha/hora las calcula el TRIGGER en PostgreSQL.
app.post('/api/asistencias', async (req, res) => {
  const ip = req.ip || 'desconocida'
  const espera = limiteMarcaje.excedido(ip)
  if (espera > 0) {
    return res.status(429).json({
      resultado: 'ESPERA',
      mensaje: `Demasiados intentos desde esta terminal. Espere ${Math.ceil(espera / 1000)} s.`,
    })
  }
  limiteMarcaje.registrar(ip)

  const foto = decodificarFotoJpeg((req.body as { fotoBase64?: unknown } | undefined)?.fotoBase64)
  if (!foto.ok) return res.status(foto.status).json({ resultado: 'FOTO_INVALIDA', mensaje: foto.mensaje })

  let reconocimiento
  try {
    reconocimiento = await reconocerRostro(SERVICIO_FACIAL, foto.buffer)
  } catch (error) {
    if (error instanceof ErrorServicioFacial) {
      return res.status(error.status).json({
        resultado: error.status === 422 ? 'NO_RECONOCIDO' : 'SERVICIO_NO_DISPONIBLE',
        mensaje: error.message,
      })
    }
    console.error('[POST /api/asistencias] error de reconocimiento:', error)
    return res.status(503).json({ resultado: 'SERVICIO_NO_DISPONIBLE', mensaje: 'No se pudo completar el reconocimiento facial.' })
  }
  if (!reconocimiento.matched || !reconocimiento.numero_empleado) {
    return res.status(422).json({
      resultado: 'NO_RECONOCIDO',
      mensaje: 'No se reconoció el rostro. Verifique que el empleado tenga su rostro registrado e intente nuevamente.',
    })
  }
  const numero = reconocimiento.numero_empleado

  // Un solo registro a la vez por empleado (doble toque / peticiones simultáneas)
  if (asistenciasEnProceso.has(numero)) {
    return res.status(429).json({ mensaje: 'Ya se está procesando un registro para este empleado. Espere un momento.' })
  }
  asistenciasEnProceso.add(numero)

  let fotoPath: string | null = null
  try {
    const empleado = await prisma.empleado.findUnique({
      where: { numeroEmpleado: numero },
      include: { turno: true, sede: { select: { id: true, nombre: true } }, area: { select: { id: true, nombre: true } } },
    })
    if (!empleado) {
      return res.status(404).json({
        resultado: 'NO_RECONOCIDO',
        mensaje: 'El rostro coincide con una referencia, pero el empleado ya no existe en el directorio.',
      })
    }
    const resumen = resumenEmpleadoKiosco(empleado)
    if (empleado.estado === 'INACTIVO')
      return res.status(403).json({
        resultado: 'INACTIVO',
        empleado: resumen,
        mensaje: 'El empleado está inactivo y no puede registrar asistencia.',
      })

    const hoy = getTodayDate()
    const asistenciasHoy = await prisma.asistencia.findMany({
      where: { numeroEmpleado: numero, fecha: hoy },
      orderBy: { timestamp: 'asc' },
      select: { tipoAsistencia: true, timestamp: true },
    })

    const ultimo = asistenciasHoy[asistenciasHoy.length - 1]
    if (ultimo && INTERVALO_MIN_ASISTENCIA_SEG > 0) {
      const transcurridoSeg = (Date.now() - ultimo.timestamp.getTime()) / 1000
      if (transcurridoSeg < INTERVALO_MIN_ASISTENCIA_SEG) {
        const espera = Math.ceil(INTERVALO_MIN_ASISTENCIA_SEG - transcurridoSeg)
        return res.status(429).json({
          resultado: 'ESPERA',
          empleado: resumen,
          mensaje: `Ya se registró ${ultimo.tipoAsistencia} hace unos segundos. Espere ${espera} s antes del siguiente registro.`,
        })
      }
    }

    const tiposHoy = asistenciasHoy.map((a) => a.tipoAsistencia as string)
    const siguiente = determinarSiguienteEvento(tiposHoy)

    if (siguiente === 'JORNADA_COMPLETADA')
      return res.status(409).json({
        resultado: 'JORNADA_COMPLETADA',
        mensaje: '¡Jornada completada!',
        siguiente,
        empleado: resumen,
        asistenciasHoy: await asistenciasDelDia(numero),
      })

    if (tiposHoy.includes(siguiente))
      return res.status(409).json({ mensaje: `Ya existe registro de ${siguiente} para hoy.`, siguiente })

    const tipo = siguiente as TipoAsistencia
    const now = new Date()

    // Puntualidad y minutos reales contra el turno (reloj de pared de México)
    const puntualidad = calcularPuntualidad(tipo, empleado.turno, partesLocales(now))
    const estatusPuntualidad = puntualidad.estatus

    // Guardar el JPEG ya validado en el directorio privado (nombre no predecible)
    const fotoFilename = `${numero}_${Date.now()}_${randomUUID()}.jpg`
    fotoPath = path.join(UPLOADS_DIR, fotoFilename)
    fs.writeFileSync(fotoPath, foto.buffer, { mode: 0o600 })
    const rutaReferencia = `/uploads/asistencias/${fotoFilename}`

    // Transacción: Asistencia + Fotografia
    // NOTA: NO enviamos fecha ni hora — el trigger trg_asistencia_fecha_hora las calcula en RDS
    const resultado = await prisma.$transaction(async (tx) => {
      const asistencia = await tx.asistencia.create({
        data: {
          numeroEmpleado: numero,
          tipoAsistencia: tipo as any,
          estatusPuntualidad,
          minutosRetardo: puntualidad.minutosRetardo,
          minutosSalidaAnticipada: puntualidad.minutosSalidaAnticipada,
          turnoId: empleado.turnoId ?? null,
          timestamp: now,
        },
      })
      const fotografia = await tx.fotografia.create({
        data: {
          asistenciaId: asistencia.id,
          rutaReferencia,
        },
      })
      return { asistencia, fotografia }
    })
    fotoPath = null // guardada correctamente; no borrar

    return res.status(201).json({
      resultado: 'REGISTRADO',
      mensaje: `Asistencia registrada: ${tipo}`,
      empleado: resumen,
      asistenciasHoy: await asistenciasDelDia(numero),
      reconocimiento: { distancia: reconocimiento.distancia, umbral: reconocimiento.umbral },
      tipo,
      estatusPuntualidad,
      minutosRetardo: puntualidad.minutosRetardo,
      minutosSalidaAnticipada: puntualidad.minutosSalidaAnticipada,
      siguiente: determinarSiguienteEvento([...tiposHoy, tipo]),
      asistencia: resultado.asistencia,
      fotografiaId: resultado.fotografia.id,
      timestamp: resultado.asistencia.timestamp,
      // Calculadas por el trigger en America/Mexico_City (RETURNING del INSERT)
      fecha: fechaString(resultado.asistencia.fecha as Date),
      hora: horaString(resultado.asistencia.hora as Date),
    })
  } catch (error: any) {
    if (error?.code === 'P2002')
      return res.status(409).json({ resultado: 'DUPLICADO', mensaje: 'Ya existe registro para ese evento hoy.' })
    console.error('[POST /api/asistencias] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al registrar asistencia.' })
  } finally {
    // Si la transacción falló, eliminar la foto huérfana del disco
    if (fotoPath) fs.rmSync(fotoPath, { force: true })
    asistenciasEnProceso.delete(numero)
  }
})

// Proyección y formato compartidos por el reportador y el dashboard
const SELECT_ASISTENCIA_REPORTE = {
  id: true,
  tipoAsistencia: true,
  estatusPuntualidad: true,
  minutosRetardo: true,
  minutosSalidaAnticipada: true,
  fecha: true,
  hora: true,
  timestamp: true,
  empleado: {
    select: {
      numeroEmpleado: true,
      nombreCompleto: true,
      sede: { select: { nombre: true } },
      area: { select: { nombre: true } },
    },
  },
  fotografias: { select: { id: true }, take: 1 },
} satisfies Prisma.AsistenciaSelect

type AsistenciaReporte = Prisma.AsistenciaGetPayload<{ select: typeof SELECT_ASISTENCIA_REPORTE }>

function mapAsistenciaReporte(a: AsistenciaReporte) {
  return {
    id: a.id,
    tipo: a.tipoAsistencia,
    estatusPuntualidad: a.estatusPuntualidad,
    minutosRetardo: a.minutosRetardo,
    minutosSalidaAnticipada: a.minutosSalidaAnticipada,
    fecha: fechaString(a.fecha),
    hora: horaString(a.hora),
    timestamp: a.timestamp,
    numeroEmpleado: a.empleado.numeroEmpleado,
    nombre: a.empleado.nombreCompleto,
    sede: a.empleado.sede?.nombre ?? null,
    area: a.empleado.area?.nombre ?? null,
    tieneFotografia: a.fotografias.length > 0,
    fotografiaId: a.fotografias[0]?.id ?? null,
  }
}

// GET /api/asistencias — reportador con filtros y paginación (protegido)
app.get('/api/asistencias', autenticarAdmin, async (req, res) => {
  try {
    const { fecha, desde, hasta, mes, q, sede, area, tipo, page, limit } = req.query as any

    const pageNum = Math.max(1, parseInt(page as string) || 1)
    const limitNum = Math.min(50, Math.max(1, parseInt(limit as string) || 20))
    const skip = (pageNum - 1) * limitNum

    const where: any = {}
    const hasOtherFilter = q || sede || area || tipo

    if (fecha) {
      const dia = parseLocalDate(fecha as string)
      if (dia) where.fecha = dia
    } else if (desde || hasta) {
      where.fecha = {}
      if (desde) { const d = parseLocalDate(desde as string); if (d) where.fecha.gte = d }
      if (hasta) { const h = parseLocalDate(hasta as string); if (h) where.fecha.lte = h }
      if (Object.keys(where.fecha).length === 0) delete where.fecha
    } else if (mes) {
      const [y, mo] = String(mes).split('-').map(Number)
      if (y && mo) where.fecha = { gte: primerDiaMes(y, mo), lte: ultimoDiaMes(y, mo) }
    } else if (!hasOtherFilter) {
      where.fecha = getTodayDate()
    }

    if (tipo && SECUENCIA.includes(String(tipo) as any)) where.tipoAsistencia = String(tipo)

    const empleadoWhere: any = {}
    if (q) {
      const qq = String(q).trim()
      empleadoWhere.OR = [
        { numeroEmpleado: { contains: qq, mode: 'insensitive' } },
        { nombreCompleto: { contains: qq, mode: 'insensitive' } },
      ]
    }
    // Filtrar por nombre de sede/área via relación
    if (sede) empleadoWhere.sede = { nombre: { contains: String(sede), mode: 'insensitive' } }
    if (area) empleadoWhere.area = { nombre: { contains: String(area), mode: 'insensitive' } }
    if (Object.keys(empleadoWhere).length > 0) where.empleado = empleadoWhere

    const [total, data] = await Promise.all([
      prisma.asistencia.count({ where }),
      prisma.asistencia.findMany({
        where,
        orderBy: { timestamp: 'desc' },
        skip,
        take: limitNum,
        select: SELECT_ASISTENCIA_REPORTE,
      }),
    ])

    const mapped = data.map(mapAsistenciaReporte)

    return res.json({ data: mapped, total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) })
  } catch (error) {
    console.error('[GET /api/asistencias] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar asistencias.' })
  }
})

// GET /api/asistencias/exportar — exportar a Excel (protegido)
app.get('/api/asistencias/exportar', autenticarAdmin, async (req, res) => {
  try {
    const { fecha, desde, hasta, mes, q, sede, area, tipo } = req.query as any

    const whereBase: any = {}
    const empleadoWhere: any = {}
    if (q) {
      const qq = String(q).trim()
      empleadoWhere.OR = [
        { numeroEmpleado: { contains: qq, mode: 'insensitive' } },
        { nombreCompleto: { contains: qq, mode: 'insensitive' } },
      ]
    }
    if (sede) empleadoWhere.sede = { nombre: { contains: String(sede), mode: 'insensitive' } }
    if (area) empleadoWhere.area = { nombre: { contains: String(area), mode: 'insensitive' } }
    if (Object.keys(empleadoWhere).length > 0) whereBase.empleado = empleadoWhere
    if (tipo && SECUENCIA.includes(String(tipo) as any)) whereBase.tipoAsistencia = String(tipo)

    let dias: Date[] = []
    let nombreArchivo = 'Asistencias.xlsx'
    const sheetNameFromDate = (d: Date) =>
      `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`

    if (fecha) {
      const d = parseLocalDate(fecha as string)
      if (!d) return res.status(400).json({ mensaje: 'Fecha no válida.' })
      dias = [d]; whereBase.fecha = d
      nombreArchivo = `Asistencias_${sheetNameFromDate(d)}.xlsx`
    } else if (desde || hasta) {
      const d = desde ? parseLocalDate(desde as string) : null
      const h = hasta ? parseLocalDate(hasta as string) : null
      if ((desde && !d) || (hasta && !h)) return res.status(400).json({ mensaje: 'Rango de fechas no válido.' })
      const start = (d || h) as Date; const end = (h || d) as Date
      if (start.getTime() > end.getTime())
        return res.status(400).json({ mensaje: 'La fecha "desde" no puede ser posterior a "hasta".' })
      const diff = Math.round((end.getTime() - start.getTime()) / 86400000) + 1
      if (diff > 31) return res.status(400).json({ mensaje: 'Periodo máximo 31 días.' })
      for (let i = 0; i < diff; i++)
        dias.push(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i)))
      whereBase.fecha = { gte: start, lte: end }
      nombreArchivo = `Asistencias_${sheetNameFromDate(start)}_a_${sheetNameFromDate(end)}.xlsx`
    } else {
      // Mes solicitado (YYYY-MM) o, por defecto, el mes en curso en America/Mexico_City
      let y: number
      let mo: number
      if (mes) {
        const m = String(mes).trim().match(/^(\d{4})-(\d{2})$/)
        if (!m || Number(m[2]) < 1 || Number(m[2]) > 12)
          return res.status(400).json({ mensaje: 'Mes no válido. Use el formato YYYY-MM.' })
        y = Number(m[1]); mo = Number(m[2])
      } else {
        const hoy = partesLocales(new Date())
        y = hoy.y; mo = hoy.m
      }
      const first = primerDiaMes(y, mo); const last = ultimoDiaMes(y, mo)
      const daysInMonth = last.getUTCDate()
      for (let day = 1; day <= daysInMonth; day++) dias.push(new Date(Date.UTC(y, mo - 1, day)))
      whereBase.fecha = { gte: first, lte: last }
      nombreArchivo = `Asistencias_${y}-${String(mo).padStart(2, '0')}.xlsx`
    }

    const asistencias = await prisma.asistencia.findMany({
      where: whereBase,
      orderBy: [{ empleado: { numeroEmpleado: 'asc' } }, { hora: 'asc' }],
      select: {
        tipoAsistencia: true,
        estatusPuntualidad: true,
        minutosRetardo: true,
        minutosSalidaAnticipada: true,
        fecha: true,
        hora: true,
        empleado: {
          select: {
            numeroEmpleado: true,
            nombreCompleto: true,
            sede: { select: { nombre: true } },
            area: { select: { nombre: true } },
          },
        },
      },
    })

    const grupos: Record<string, typeof asistencias> = {}
    for (const a of asistencias) {
      const f = a.fecha as Date
      const key = `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}-${String(f.getUTCDate()).padStart(2, '0')}`
      if (!grupos[key]) grupos[key] = []
      grupos[key].push(a)
    }

    const headers = [
      'Número de empleado', 'Nombre completo', 'Sede', 'Área', 'Tipo de asistencia',
      'Estatus puntualidad', 'Minutos de retardo', 'Minutos de salida anticipada', 'Fecha', 'Hora',
    ]
    const wb = XLSX.utils.book_new()

    for (const dia of dias) {
      const key = `${dia.getUTCFullYear()}-${String(dia.getUTCMonth() + 1).padStart(2, '0')}-${String(dia.getUTCDate()).padStart(2, '0')}`
      const lista = grupos[key] || []
      const sheetData: any[][] = [headers]
      for (const a of lista) {
        sheetData.push([
          a.empleado.numeroEmpleado,
          a.empleado.nombreCompleto,
          a.empleado.sede?.nombre ?? '',
          a.empleado.area?.nombre ?? '',
          a.tipoAsistencia,
          a.estatusPuntualidad,
          a.minutosRetardo ?? '',
          a.minutosSalidaAnticipada ?? '',
          fechaString(a.fecha as Date),
          horaString(a.hora as Date),
        ])
      }
      const ws = XLSX.utils.aoa_to_sheet(sheetData)
      ws['!cols'] = [
        { wch: 18 }, { wch: 30 }, { wch: 20 }, { wch: 20 }, { wch: 20 },
        { wch: 18 }, { wch: 18 }, { wch: 26 }, { wch: 12 }, { wch: 12 },
      ]
      XLSX.utils.book_append_sheet(wb, ws, sheetNameFromDate(dia))
    }

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${nombreArchivo}"`)
    res.setHeader('Content-Length', String(buf.length))
    return res.send(buf)
  } catch (error) {
    console.error('[GET /api/asistencias/exportar] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al exportar.' })
  }
})

// GET /api/dashboard/resumen — métricas agregadas del día para el panel (protegido)
// Se calculan en PostgreSQL (count/groupBy) para no descargar todos los marcajes.
app.get('/api/dashboard/resumen', autenticarAdmin, async (req, res) => {
  try {
    let dia = getTodayDate()
    if (req.query.fecha !== undefined) {
      const d = parseLocalDate(String(req.query.fecha))
      if (!d) return res.status(400).json({ mensaje: 'Fecha no válida. Use el formato YYYY-MM-DD.' })
      dia = d
    }
    const fecha = fechaString(dia)

    const [empleadosPorEstado, porTipoRaw, porPuntualidadRaw, porHoraRaw, distintosRaw, ultimos, minutos] =
      await Promise.all([
        prisma.empleado.groupBy({ by: ['estado'], _count: { _all: true } }),
        prisma.asistencia.groupBy({ by: ['tipoAsistencia'], where: { fecha: dia }, _count: { _all: true } }),
        prisma.asistencia.groupBy({ by: ['estatusPuntualidad'], where: { fecha: dia }, _count: { _all: true } }),
        prisma.$queryRaw<{ hora: number; total: number }[]>`
          SELECT EXTRACT(HOUR FROM hora)::int AS hora, COUNT(*)::int AS total
          FROM asistencias
          WHERE fecha = ${fecha}::date
          GROUP BY 1
          ORDER BY 1`,
        prisma.$queryRaw<{ total: number }[]>`
          SELECT COUNT(DISTINCT numero_empleado)::int AS total
          FROM asistencias
          WHERE fecha = ${fecha}::date`,
        prisma.asistencia.findMany({
          orderBy: { timestamp: 'desc' },
          take: 5,
          select: SELECT_ASISTENCIA_REPORTE,
        }),
        prisma.asistencia.aggregate({
          where: { fecha: dia },
          _sum: { minutosRetardo: true, minutosSalidaAnticipada: true },
        }),
      ])

    const activos = empleadosPorEstado.find((e) => e.estado === 'ACTIVO')?._count._all ?? 0
    const inactivos = empleadosPorEstado.find((e) => e.estado === 'INACTIVO')?._count._all ?? 0

    const porTipo = Object.fromEntries(SECUENCIA.map((t) => [t, 0])) as Record<TipoAsistencia, number>
    for (const fila of porTipoRaw) porTipo[fila.tipoAsistencia as TipoAsistencia] = fila._count._all

    const porPuntualidad = { A_TIEMPO: 0, RETARDO: 0, SALIDA_ANTICIPADA: 0, NO_APLICA: 0 }
    for (const fila of porPuntualidadRaw) porPuntualidad[fila.estatusPuntualidad] = fila._count._all

    return res.json({
      fecha,
      empleados: { total: activos + inactivos, activos, inactivos },
      marcajes: {
        total: Object.values(porTipo).reduce((acc, n) => acc + n, 0),
        empleadosConMarcaje: Number(distintosRaw[0]?.total ?? 0),
        porTipo,
        porPuntualidad,
        porHora: porHoraRaw.map((f) => ({ hora: Number(f.hora), total: Number(f.total) })),
        minutosRetardoTotal: minutos._sum.minutosRetardo ?? 0,
        minutosSalidaAnticipadaTotal: minutos._sum.minutosSalidaAnticipada ?? 0,
      },
      ultimos: ultimos.map(mapAsistenciaReporte),
    })
  } catch (error) {
    console.error('[GET /api/dashboard/resumen] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al calcular el resumen del panel.' })
  }
})

// GET /api/asistencias/:id/fotografia — entrega la imagen de evidencia
app.get('/api/asistencias/:id/fotografia', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  if (!id) return res.status(400).json({ mensaje: 'Id requerido.' })
  if (!esUuid(id)) return res.status(404).json({ mensaje: 'Fotografía no encontrada.' })
  try {
    const foto = await prisma.fotografia.findFirst({ where: { asistenciaId: id } })
    if (!foto) return res.status(404).json({ mensaje: 'Fotografía no encontrada.' })
    const fileName = path.basename(foto.rutaReferencia)
    if (!fileName || fileName === '.' || fileName === '..') {
      return res.status(404).json({ mensaje: 'Archivo de fotografía no encontrado.' })
    }

    const filePath = path.resolve(UPLOADS_DIR, fileName)
    const relativePath = path.relative(UPLOADS_DIR, filePath)
    if (
      relativePath.startsWith('..') ||
      path.isAbsolute(relativePath) ||
      !fs.existsSync(filePath)
    ) {
      return res.status(404).json({ mensaje: 'Archivo de fotografía no encontrado.' })
    }

    res.setHeader('Cache-Control', 'private, no-store')
    return res.sendFile(filePath)
  } catch (error) {
    console.error('[GET /api/asistencias/:id/fotografia] error:', error)
    return res.status(500).json({ mensaje: 'Error interno.' })
  }
})

// PATCH /api/asistencias/:id — corregir tipo
app.patch('/api/asistencias/:id', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  const { tipo, motivo: motivoRaw } = req.body as { tipo?: string; motivo?: unknown }
  if (!id) return res.status(400).json({ mensaje: 'Id requerido.' })
  if (!tipo) return res.status(400).json({ mensaje: 'Tipo requerido.' })
  const motivoValido = validarMotivo(motivoRaw)
  if (!motivoValido.ok) return res.status(400).json({ mensaje: motivoValido.mensaje })
  const nuevoTipo = String(tipo).trim().toUpperCase()
  if (!SECUENCIA.includes(nuevoTipo as any))
    return res.status(400).json({ mensaje: 'Tipo inválido.' })
  if (!esUuid(id)) return res.status(404).json({ mensaje: 'Asistencia no encontrada.' })

  try {
    const existente = await prisma.asistencia.findUnique({
      where: { id },
      select: { id: true, numeroEmpleado: true, fecha: true, tipoAsistencia: true },
    })
    if (!existente) return res.status(404).json({ mensaje: 'Asistencia no encontrada.' })
    if (existente.tipoAsistencia === nuevoTipo) return res.json({ mensaje: 'Sin cambios.' })

    const delDia = await prisma.asistencia.findMany({
      where: { numeroEmpleado: existente.numeroEmpleado, fecha: existente.fecha },
      orderBy: { timestamp: 'asc' },
      select: { id: true, tipoAsistencia: true },
    })
    const simulados = delDia.map((a) => (a.id === id ? nuevoTipo : (a.tipoAsistencia as string)))
    if (new Set(simulados).size !== simulados.length)
      return res.status(400).json({ mensaje: `Tipo ${nuevoTipo} ya existe ese día.` })
    if (!isValidPrefix(simulados))
      return res.status(400).json({ mensaje: 'Corrección inválida: dejaría secuencia incorrecta.' })

    const actualizado = await prisma.asistencia.update({
      where: { id },
      data: { tipoAsistencia: nuevoTipo as any },
      select: { id: true, tipoAsistencia: true },
    })
    await registrarAuditoria({
      administradorId: (req as any).admin?.id,
      accion: 'CORREGIR_ASISTENCIA',
      entidadAfectada: 'asistencias',
      referenciaId: id,
      detalle: {
        numeroEmpleado: existente.numeroEmpleado,
        fecha: fechaString(existente.fecha as Date),
        de: existente.tipoAsistencia,
        a: nuevoTipo,
        motivo: motivoValido.valor,
      },
      ipOrigen: req.ip,
    })
    return res.json({ mensaje: 'Asistencia corregida.', asistencia: actualizado })
  } catch (error: any) {
    if (error?.code === 'P2002') return res.status(409).json({ mensaje: 'Ya existe ese tipo ese día.' })
    console.error('[PATCH /api/asistencias/:id] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al corregir.' })
  }
})

// DELETE /api/asistencias/:id
app.delete('/api/asistencias/:id', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  if (!id) return res.status(400).json({ mensaje: 'Id requerido.' })
  const motivoValido = validarMotivo((req.body as { motivo?: unknown } | undefined)?.motivo)
  if (!motivoValido.ok) return res.status(400).json({ mensaje: motivoValido.mensaje })
  if (!esUuid(id)) return res.status(404).json({ mensaje: 'Asistencia no encontrada.' })
  try {
    const existente = await prisma.asistencia.findUnique({
      where: { id },
      select: { id: true, numeroEmpleado: true, fecha: true, hora: true, tipoAsistencia: true, estatusPuntualidad: true },
    })
    if (!existente) return res.status(404).json({ mensaje: 'Asistencia no encontrada.' })

    const delDia = await prisma.asistencia.findMany({
      where: { numeroEmpleado: existente.numeroEmpleado, fecha: existente.fecha },
      orderBy: { timestamp: 'asc' },
      select: { id: true, tipoAsistencia: true },
    })
    const restantes = delDia.filter((a) => a.id !== id).map((a) => a.tipoAsistencia as string)
    if (!isValidPrefix(restantes))
      return res.status(400).json({ mensaje: 'No se puede eliminar: dejaría secuencia inválida. Elimine desde el último evento.' })

    const fotos = await prisma.fotografia.findMany({ where: { asistenciaId: id }, select: { rutaReferencia: true } })
    await prisma.asistencia.delete({ where: { id } })
    // Fotografia (registro) se borra por CASCADE; el archivo en disco se elimina aquí
    for (const f of fotos) {
      const nombre = path.basename(f.rutaReferencia)
      if (nombre && nombre !== '.' && nombre !== '..') fs.rmSync(path.join(UPLOADS_DIR, nombre), { force: true })
    }
    await registrarAuditoria({
      administradorId: (req as any).admin?.id,
      accion: 'ELIMINAR_ASISTENCIA',
      entidadAfectada: 'asistencias',
      referenciaId: id,
      detalle: {
        numeroEmpleado: existente.numeroEmpleado,
        tipo: existente.tipoAsistencia,
        fecha: fechaString(existente.fecha as Date),
        hora: horaString(existente.hora as Date),
        estatusPuntualidad: existente.estatusPuntualidad,
        motivo: motivoValido.valor,
      },
      ipOrigen: req.ip,
    })
    return res.json({ mensaje: 'Asistencia eliminada.' })
  } catch (error) {
    console.error('[DELETE /api/asistencias/:id] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al eliminar.' })
  }
})

// ============================================================
// 5. ADMINISTRADORES / AUTH
// ============================================================

// Hash bcrypt (10 rondas) de un valor aleatorio, para igualar tiempos en el login
const HASH_FICTICIO = bcrypt.hashSync(generarPasswordTemporal(24), 10)

// POST /api/admin/login
app.post('/api/admin/login', async (req, res) => {
  const { usuario, password } = req.body as { usuario?: string; password?: string }
  if (!usuario?.trim() || !password?.trim())
    return res.status(400).json({ mensaje: 'Ingrese usuario o correo y contraseña.' })

  const claveIntentos = `${req.ip}|${usuario.trim().toLowerCase()}`
  const bloqueoMs = loginBloqueado(claveIntentos)
  if (bloqueoMs > 0) {
    return res.status(429).json({
      mensaje: `Demasiados intentos fallidos. Intente de nuevo en ${Math.ceil(bloqueoMs / 60000)} min.`,
    })
  }

  try {
    // "usuario" acepta el nombre de usuario o el correo corporativo (@carga-aerea.com)
    const identificador = clasificarIdentificadorLogin(usuario)
    const admin = !identificador
      ? null
      : identificador.tipo === 'email'
        ? await prisma.administrador.findUnique({ where: { email: identificador.valor } })
        : await prisma.administrador.findUnique({ where: { username: identificador.valor } })
    if (!admin) {
      // Se compara contra un hash ficticio para que el tiempo de respuesta no
      // revele si la cuenta existe; el mensaje es el mismo que con contraseña errónea.
      await bcrypt.compare(password, HASH_FICTICIO)
      registrarFalloLogin(claveIntentos)
      return res.status(401).json({ mensaje: 'Usuario/correo o contraseña incorrectos.' })
    }

    const ok = await bcrypt.compare(password, admin.passwordHash)
    if (!ok) {
      registrarFalloLogin(claveIntentos)
      return res.status(401).json({ mensaje: 'Usuario/correo o contraseña incorrectos.' })
    }
    // Se revisa después de la contraseña para no revelar qué cuentas existen
    if (!admin.activo) return res.status(403).json({ mensaje: 'La cuenta está desactivada.' })
    fallosLogin.delete(claveIntentos)

    const accesoAnterior = admin.ultimoAcceso
    await prisma.administrador.update({ where: { id: admin.id }, data: { ultimoAcceso: new Date() } })

    const token = jwt.sign({ id: admin.id, usuario: admin.username, rol: admin.rol }, JWT_SECRET, { expiresIn: '8h' })
    await registrarAuditoria({
      administradorId: admin.id,
      accion: 'LOGIN',
      entidadAfectada: 'administradores',
      referenciaId: admin.id,
      ipOrigen: req.ip,
    })
    return res.json({
      token,
      id: admin.id,
      usuario: admin.username,
      rol: admin.rol,
      nombre: admin.nombre,
      email: admin.email,
      debeCambiarPassword: admin.debeCambiarPassword,
      ultimoAcceso: accesoAnterior,
    })
  } catch (error) {
    console.error('[POST /api/admin/login] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al iniciar sesión.' })
  }
})

// GET /api/admin/me
app.get('/api/admin/me', autenticarAdminConCambioPendiente, async (req, res) => {
  try {
    const admin = await prisma.administrador.findUnique({
      where: { id: (req as any).admin.id },
      select: SELECT_PERFIL_ADMIN,
    })
    if (!admin) return res.status(401).json({ mensaje: 'Sesión no válida.' })
    return res.json({ admin })
  } catch (error) {
    console.error('[GET /api/admin/me] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar el perfil.' })
  }
})

// POST /api/admin/registro — alta de nuevo administrador con código
app.post('/api/admin/registro', async (req, res) => {
  const { usuario, password, authorizationCode, email } = req.body as {
    usuario?: string
    password?: string
    authorizationCode?: string
    email?: string
  }

  if (!CODIGO_REGISTRO_ADMIN) {
    return res.status(403).json({
      mensaje: 'El registro de administradores está deshabilitado. Solicite el alta a un SUPERADMIN.',
    })
  }
  const ipRegistro = req.ip || 'desconocida'
  const esperaRegistro = limiteRegistroAdmin.excedido(ipRegistro)
  if (esperaRegistro > 0) {
    return res.status(429).json({
      mensaje: `Demasiados intentos de registro. Intente de nuevo en ${Math.ceil(esperaRegistro / 60000)} min.`,
    })
  }
  // El código se valida EXCLUSIVAMENTE aquí, en tiempo constante
  if (!codigoCoincide(authorizationCode, CODIGO_REGISTRO_ADMIN)) {
    limiteRegistroAdmin.registrar(ipRegistro)
    return res.status(403).json({ mensaje: 'Código de autorización inválido.' })
  }

  const u = (usuario || '').trim()
  const p = (password || '').trim()
  if (!u || !p) return res.status(400).json({ mensaje: 'Usuario y contraseña son requeridos.' })
  if (!passwordSegura(p)) return res.status(400).json({ mensaje: PASSWORD_REGLA })
  let emailNormalizado: string | null = null
  if (email !== undefined && email !== null && String(email).trim() !== '') {
    const emailValido = validarEmailAdmin(email)
    if (!emailValido.ok) return res.status(400).json({ mensaje: emailValido.mensaje })
    emailNormalizado = emailValido.valor
  }

  try {
    const existe = await prisma.administrador.findUnique({ where: { username: u } })
    if (existe) return res.status(409).json({ mensaje: 'El usuario ya existe.' })
    if (emailNormalizado && (await prisma.administrador.findUnique({ where: { email: emailNormalizado } })))
      return res.status(409).json({ mensaje: 'El correo ya está registrado.' })

    const hash = await bcrypt.hash(p, 10)
    const nuevo = await prisma.administrador.create({
      data: { username: u, passwordHash: hash, nombre: u, rol: 'ADMIN', email: emailNormalizado },
      select: { id: true, username: true, rol: true, email: true },
    })
    await registrarAuditoria({
      administradorId: nuevo.id,
      accion: 'REGISTRO_ADMIN',
      entidadAfectada: 'administradores',
      referenciaId: nuevo.id,
      detalle: { username: nuevo.username, rol: nuevo.rol, email: nuevo.email },
      ipOrigen: req.ip,
    })
    return res.status(201).json(nuevo)
  } catch (error: any) {
    if (error?.code === 'P2002') return res.status(409).json({ mensaje: 'El usuario o el correo ya están registrados.' })
    console.error('[POST /api/admin/registro] error:', error)
    return res.status(500).json({ mensaje: 'Error al registrar administrador.' })
  }
})

// PUT /api/admin/password — cambio de contraseña
app.put('/api/admin/password', autenticarAdminConCambioPendiente, async (req, res) => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string
    newPassword?: string
  }
  const adminId = (req as any).admin?.id
  if (!adminId) return res.status(401).json({ mensaje: 'No autenticado.' })
  if (!currentPassword?.trim() || !newPassword?.trim())
    return res.status(400).json({ mensaje: 'Contraseña actual y nueva son requeridas.' })
  if (!passwordSegura(newPassword)) return res.status(400).json({ mensaje: PASSWORD_REGLA })

  try {
    const admin = await prisma.administrador.findUnique({ where: { id: adminId } })
    if (!admin) return res.status(404).json({ mensaje: 'Administrador no encontrado.' })

    const ok = await bcrypt.compare(currentPassword, admin.passwordHash)
    if (!ok) return res.status(400).json({ mensaje: 'La contraseña actual es incorrecta.' })
    if (await bcrypt.compare(newPassword, admin.passwordHash))
      return res.status(400).json({ mensaje: 'La nueva contraseña debe ser diferente a la actual.' })

    const hash = await bcrypt.hash(newPassword, 10)
    // Completar el cambio también libera el bloqueo de "contraseña temporal"
    await prisma.administrador.update({
      where: { id: adminId },
      data: { passwordHash: hash, debeCambiarPassword: false },
    })
    await registrarAuditoria({
      administradorId: adminId,
      accion: 'CAMBIO_PASSWORD',
      entidadAfectada: 'administradores',
      referenciaId: adminId,
      detalle: { eraTemporal: admin.debeCambiarPassword },
      ipOrigen: req.ip,
    })
    return res.json({ mensaje: 'Contraseña actualizada correctamente.' })
  } catch (error) {
    console.error('[PUT /api/admin/password] error:', error)
    return res.status(500).json({ mensaje: 'Error al actualizar contraseña.' })
  }
})

// GET /api/admin/usuarios — administradores registrados (solo SUPERADMIN)
app.get('/api/admin/usuarios', autenticarAdmin, requerirRol('SUPERADMIN'), async (_req, res) => {
  try {
    const admins = await prisma.administrador.findMany({
      orderBy: { username: 'asc' },
      select: SELECT_PERFIL_ADMIN,
    })
    return res.json(admins)
  } catch (error) {
    console.error('[GET /api/admin/usuarios] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al listar administradores.' })
  }
})

// PATCH /api/admin/usuarios/:id/email — asigna o corrige el correo corporativo (solo SUPERADMIN)
app.patch('/api/admin/usuarios/:id/email', autenticarAdmin, requerirRol('SUPERADMIN'), async (req, res) => {
  const id = String(req.params.id || '').trim()
  if (!esUuid(id)) return res.status(404).json({ mensaje: 'Administrador no encontrado.' })
  const emailValido = validarEmailAdmin((req.body as { email?: unknown } | undefined)?.email)
  if (!emailValido.ok) return res.status(400).json({ mensaje: emailValido.mensaje })
  try {
    const actual = await prisma.administrador.findUnique({ where: { id }, select: { id: true, email: true } })
    if (!actual) return res.status(404).json({ mensaje: 'Administrador no encontrado.' })
    if (actual.email === emailValido.valor) {
      return res.json(await prisma.administrador.findUnique({ where: { id }, select: SELECT_PERFIL_ADMIN }))
    }
    const enUso = await prisma.administrador.findUnique({ where: { email: emailValido.valor }, select: { id: true } })
    if (enUso && enUso.id !== id) return res.status(409).json({ mensaje: 'El correo ya está registrado en otra cuenta.' })

    const actualizado = await prisma.administrador.update({
      where: { id },
      data: { email: emailValido.valor },
      select: SELECT_PERFIL_ADMIN,
    })
    await registrarAuditoria({
      administradorId: (req as any).admin.id,
      accion: 'CAMBIAR_EMAIL_ADMIN',
      entidadAfectada: 'administradores',
      referenciaId: id,
      detalle: { de: actual.email, a: emailValido.valor },
      ipOrigen: req.ip,
    })
    return res.json(actualizado)
  } catch (error: any) {
    if (error?.code === 'P2002') return res.status(409).json({ mensaje: 'El correo ya está registrado en otra cuenta.' })
    console.error('[PATCH /api/admin/usuarios/:id/email] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al actualizar el correo.' })
  }
})

// POST /api/admin/usuarios/:id/restablecer-password — contraseña temporal (solo SUPERADMIN)
// Sin servidor de correo: la contraseña se devuelve UNA sola vez para entregarla en persona.
app.post(
  '/api/admin/usuarios/:id/restablecer-password',
  autenticarAdmin,
  requerirRol('SUPERADMIN'),
  async (req, res) => {
    const id = String(req.params.id || '').trim()
    if (!esUuid(id)) return res.status(404).json({ mensaje: 'Administrador no encontrado.' })
    const solicitanteId = (req as any).admin.id
    if (id === solicitanteId) {
      return res.status(400).json({ mensaje: 'Para su propia cuenta use "Cambio de Contraseña" en Configuración.' })
    }
    try {
      const objetivo = await prisma.administrador.findUnique({ where: { id }, select: { id: true, username: true } })
      if (!objetivo) return res.status(404).json({ mensaje: 'Administrador no encontrado.' })

      const passwordTemporal = generarPasswordTemporal()
      await prisma.administrador.update({
        where: { id },
        data: { passwordHash: await bcrypt.hash(passwordTemporal, 10), debeCambiarPassword: true },
      })
      await registrarAuditoria({
        administradorId: solicitanteId,
        accion: 'RESTABLECER_PASSWORD',
        entidadAfectada: 'administradores',
        referenciaId: id,
        // Nunca se guarda la contraseña en la bitácora
        detalle: { username: objetivo.username },
        ipOrigen: req.ip,
      })
      res.setHeader('Cache-Control', 'no-store')
      return res.json({
        mensaje: `Contraseña temporal generada para ${objetivo.username}. Deberá cambiarla al iniciar sesión.`,
        username: objetivo.username,
        passwordTemporal,
      })
    } catch (error) {
      console.error('[POST /api/admin/usuarios/:id/restablecer-password] error:', error)
      return res.status(500).json({ mensaje: 'Error interno al restablecer la contraseña.' })
    }
  },
)

// ============================================================
// 6. BIOMETRÍA (proxy autenticado hacia el microservicio facial)
// ============================================================

/** Registra una referencia facial del empleado y la audita. */
async function registrarReferenciaFacial(
  res: any,
  numero: string,
  fotoBase64: unknown,
  auditoria: { administradorId: string; origen: 'kiosco' | 'admin'; ip?: string | null },
) {
  const foto = decodificarFotoJpeg(fotoBase64)
  if (!foto.ok) return { error: res.status(foto.status).json({ mensaje: foto.mensaje }) }
  const empleado = await prisma.empleado.findUnique({
    where: { numeroEmpleado: numero },
    include: { sede: { select: { nombre: true } }, area: { select: { nombre: true } } },
  })
  if (!empleado) return { error: res.status(404).json({ mensaje: 'Empleado no encontrado.' }) }
  try {
    const { registroId } = await registrarFotoBiometrica(
      SERVICIO_FACIAL,
      {
        numeroEmpleado: empleado.numeroEmpleado,
        nombre: empleado.nombreCompleto,
        area: empleado.area?.nombre ?? '',
        sede: empleado.sede?.nombre ?? '',
      },
      foto.buffer,
    )
    await registrarAuditoria({
      administradorId: auditoria.administradorId,
      accion: 'REGISTRAR_FOTO_BIOMETRICA',
      entidadAfectada: 'biometria_empleado',
      referenciaId: numero,
      detalle: { origen: auditoria.origen, registroId },
      ipOrigen: auditoria.ip ?? null,
    })
    return { registroId }
  } catch (error) {
    if (error instanceof ErrorServicioFacial) return { error: res.status(error.status).json({ mensaje: error.message }) }
    throw error
  }
}

// POST /api/biometria/empleados/:numero/fotos — foto adjunta desde el panel (solo admin)
// (ruta con prefijo propio para no colisionar con /api/biometria/enrolamiento/...)
app.post('/api/biometria/empleados/:numero/fotos', autenticarAdmin, async (req, res) => {
  const numero = validarNumeroEmpleado(req.params.numero)
  if (!numero.ok) return res.status(400).json({ mensaje: numero.mensaje })
  try {
    const r = await registrarReferenciaFacial(res, numero.valor, (req.body as { fotoBase64?: unknown })?.fotoBase64, {
      administradorId: (req as any).admin.id,
      origen: 'admin',
      ip: req.ip,
    })
    if ('error' in r) return r.error
    return res.status(201).json({ mensaje: 'Fotografía facial registrada.', registroId: r.registroId })
  } catch (error) {
    console.error('[POST /api/biometria/empleados/:numero/fotos] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al registrar la fotografía facial.' })
  }
})

// POST /api/biometria/enrolamientos — autoriza el registro del rostro en el Kiosco (solo admin)
app.post('/api/biometria/enrolamientos', autenticarAdmin, async (req, res) => {
  const numero = validarNumeroEmpleado((req.body as { numeroEmpleado?: unknown })?.numeroEmpleado)
  if (!numero.ok) return res.status(400).json({ mensaje: numero.mensaje })
  try {
    const empleado = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero.valor }, select: { numeroEmpleado: true } })
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })
    const adminId = (req as any).admin.id as string
    const { token, expiraEn, jti } = emitirTokenEnrolamiento(JWT_SECRET, { numeroEmpleado: numero.valor, adminId })
    await registrarAuditoria({
      administradorId: adminId,
      accion: 'AUTORIZAR_ENROLAMIENTO_FACIAL',
      entidadAfectada: 'biometria_empleado',
      referenciaId: numero.valor,
      detalle: { jti, expiraEn: new Date(expiraEn).toISOString() },
      ipOrigen: req.ip,
    })
    res.setHeader('Cache-Control', 'no-store')
    return res.status(201).json({ token, expiraEn, numeroEmpleado: numero.valor })
  } catch (error) {
    console.error('[POST /api/biometria/enrolamientos] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al autorizar el enrolamiento.' })
  }
})

/** Token de enrolamiento del Kiosco: válido, del tipo correcto y con admin aún activo. */
async function autenticarEnrolamiento(req: any, res: any, next: any) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  const datos = token ? verificarTokenEnrolamiento(JWT_SECRET, token) : null
  if (!datos) {
    return res.status(401).json({ mensaje: 'La autorización de enrolamiento no es válida o expiró. Iníciela de nuevo desde el panel Admin.' })
  }
  try {
    const admin = await prisma.administrador.findUnique({ where: { id: datos.adminId }, select: { activo: true, debeCambiarPassword: true } })
    if (!admin || !admin.activo || admin.debeCambiarPassword) {
      return res.status(401).json({ mensaje: 'El administrador que autorizó el enrolamiento ya no tiene acceso.' })
    }
    ;(req as any).enrolamiento = datos
    next()
  } catch (error) {
    console.error('[autenticarEnrolamiento] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al validar la autorización.' })
  }
}

// GET /api/biometria/enrolamiento — datos del empleado autorizado (token del Kiosco)
app.get('/api/biometria/enrolamiento', autenticarEnrolamiento, async (req, res) => {
  const datos = (req as any).enrolamiento as DatosEnrolamiento
  try {
    const empleado = await prisma.empleado.findUnique({
      where: { numeroEmpleado: datos.numeroEmpleado },
      include: { sede: { select: { id: true, nombre: true } }, area: { select: { id: true, nombre: true } } },
    })
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })
    res.setHeader('Cache-Control', 'no-store')
    return res.json({
      empleado: resumenEmpleadoKiosco(empleado),
      expiraEn: datos.expiraEn,
      capturasDisponibles: capturasEnrolamiento.disponibles(datos.jti),
    })
  } catch (error) {
    console.error('[GET /api/biometria/enrolamiento] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar el enrolamiento.' })
  }
})

// POST /api/biometria/enrolamiento/fotos — una captura del Kiosco (token del Kiosco)
app.post('/api/biometria/enrolamiento/fotos', autenticarEnrolamiento, async (req, res) => {
  const datos = (req as any).enrolamiento as DatosEnrolamiento
  if (capturasEnrolamiento.disponibles(datos.jti) <= 0) {
    return res.status(429).json({ mensaje: 'Esta autorización ya completó sus capturas. Inicie un nuevo enrolamiento desde el panel Admin.' })
  }
  try {
    const r = await registrarReferenciaFacial(res, datos.numeroEmpleado, (req.body as { fotoBase64?: unknown })?.fotoBase64, {
      administradorId: datos.adminId,
      origen: 'kiosco',
      ip: req.ip,
    })
    if ('error' in r) return r.error
    capturasEnrolamiento.registrar(datos.jti, datos.expiraEn)
    return res.status(201).json({
      mensaje: 'Captura registrada.',
      capturasRestantes: capturasEnrolamiento.disponibles(datos.jti),
    })
  } catch (error) {
    console.error('[POST /api/biometria/enrolamiento/fotos] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al registrar la captura.' })
  }
})

// ============================================================
// 7. HEALTH CHECK
// ============================================================

app.get('/api/health', (_req, res) => res.json({ ok: true }))

// ============================================================
// INICIO DEL SERVIDOR
// ============================================================

const server = app.listen(PORT, () => {
  console.log(`API escuchando en http://localhost:${PORT}`)
  console.log(`Swagger UI disponible en http://localhost:${PORT}/api/docs`)
})

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`ERROR: el puerto ${PORT} ya está en uso.`)
    process.exit(1)
  }
  console.error('ERROR al iniciar el servidor:', e)
  process.exit(1)
})
