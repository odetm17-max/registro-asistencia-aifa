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
import { swaggerDocument } from './swagger.js'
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
const PORT = 3001
const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(SERVER_DIR, '../..')

// JWT_SECRET es obligatoria
const JWT_SECRET = process.env.JWT_SECRET ?? ''
if (!JWT_SECRET) {
  console.error('ERROR: no se encontró la variable de entorno JWT_SECRET.')
  process.exit(1)
}

// Directorio para guardar fotografías de asistencia en disco
const UPLOADS_ROOT = path.join(PROJECT_ROOT, 'uploads')
const UPLOADS_DIR = path.join(UPLOADS_ROOT, 'asistencias')
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true })

app.use(cors())
app.use(express.json({ limit: '10mb' }))
// Servir fotos guardadas en disco
app.use('/uploads', express.static(UPLOADS_ROOT))

// Swagger UI - Documentación interactiva
app.get('/', (_req, res) => res.redirect('/api/docs'))
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument))
app.get('/docs', (_req, res) => res.redirect('/api/docs'))
app.get('/api/docs.json', (_req, res) => res.json(swaggerDocument))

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

// Misma regla que frontend/src/utils/passwordSecurity.ts
const PASSWORD_REGLA =
  'La contraseña debe tener al menos 8 caracteres e incluir mayúscula, minúscula, número y carácter especial.'
function passwordSegura(p: string): boolean {
  return (
    p.length >= 8 &&
    /[A-Z]/.test(p) &&
    /[a-z]/.test(p) &&
    /\d/.test(p) &&
    /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(p)
  )
}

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

// Código para registrar administradores: configurable por entorno.
const CODIGO_REGISTRO_ADMIN = (process.env.ADMIN_REGISTRO_CODIGO || '').trim() || 'CARGA-AEREA-2026'
if (!process.env.ADMIN_REGISTRO_CODIGO) {
  console.warn('AVISO: ADMIN_REGISTRO_CODIGO no está definido; se usa el código por defecto.')
}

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

function autenticarAdmin(req: any, res: any, next: any) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : null
  if (!token) return res.status(401).json({ mensaje: 'No autenticado.' })
  try {
    const payload = jwt.verify(token, JWT_SECRET)
    ;(req as any).admin = payload
    next()
  } catch {
    return res.status(401).json({ mensaje: 'Sesión no válida.' })
  }
}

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

async function cambiarEstadoEmpleado(
  numero: string,
  estado: string,
  db: ClientePrisma = prisma,
) {
  const est = estado.trim().toUpperCase()
  if (est !== 'ACTIVO' && est !== 'INACTIVO') {
    return { status: 400, body: { mensaje: 'Estado debe ser ACTIVO o INACTIVO.' } } as const
  }
  try {
    const existente = await db.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!existente) {
      return { status: 404, body: { mensaje: 'Empleado no encontrado.' } } as const
    }
    if (existente.estado === est) {
      return { status: 200, body: existente } as const
    }
    const actualizado = await db.empleado.update({
      where: { numeroEmpleado: numero },
      data: { estado: est as any },
      select: {
        numeroEmpleado: true,
        nombreCompleto: true,
        sedeId: true,
        areaId: true,
        turnoId: true,
        estado: true,
        fechaRegistro: true,
      },
    })
    return { status: 200, body: actualizado } as const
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
app.get('/api/catalogos/sedes', async (_req, res) => {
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
app.get('/api/catalogos/areas', async (_req, res) => {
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
app.get('/api/catalogos/turnos', async (_req, res) => {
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
app.get('/api/empleados/:numero', async (req, res) => {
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
  const { numeroEmpleado, nombreCompleto, sedeId, areaId, turnoId, estado } = req.body as {
    numeroEmpleado?: string
    nombreCompleto?: string
    sedeId?: string
    areaId?: string
    turnoId?: string
    estado?: string
  }

  const numero = (numeroEmpleado || '').trim()
  const nombre = (nombreCompleto || '').trim()
  const est = (estado || 'ACTIVO').trim().toUpperCase()

  if (!numero || !nombre) {
    return res.status(400).json({ mensaje: 'Número de empleado y nombre completo son requeridos.' })
  }
  if (est !== 'ACTIVO' && est !== 'INACTIVO') {
    return res.status(400).json({ mensaje: 'Estado debe ser ACTIVO o INACTIVO.' })
  }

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
        estado: est as any,
      },
      include: {
        sede: { select: { id: true, nombre: true } },
        area: { select: { id: true, nombre: true } },
        turno: { select: { id: true, nombre: true } },
      },
    })
    const adminId = (req as any).admin?.id || null
    await registrarAuditoria({
      administradorId: adminId,
      accion: 'CREAR_EMPLEADO',
      entidadAfectada: 'empleados',
      referenciaId: numero,
      detalle: { nombreCompleto: nombre },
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
  const { nombreCompleto, sedeId, areaId, turnoId, estado } = req.body as {
    nombreCompleto?: string
    sedeId?: string | null
    areaId?: string | null
    turnoId?: string | null
    estado?: string
  }

  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })

  const updates: any = {}
  if (nombreCompleto !== undefined) {
    if (!nombreCompleto.trim()) return res.status(400).json({ mensaje: 'Nombre no puede estar vacío.' })
    updates.nombreCompleto = nombreCompleto.trim()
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

    const actualizado = await prisma.empleado.update({
      where: { numeroEmpleado: numero },
      data: updates,
      include: {
        sede: { select: { id: true, nombre: true } },
        area: { select: { id: true, nombre: true } },
        turno: { select: { id: true, nombre: true } },
      },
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
  const { estado } = req.body as { estado?: string }
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })
  if (!estado) return res.status(400).json({ mensaje: 'Estado requerido.' })

  const r = await cambiarEstadoEmpleado(numero, estado)
  if (r.status === 200) {
    await registrarAuditoria({
      administradorId: (req as any).admin?.id,
      accion: estado.toUpperCase() === 'ACTIVO' ? 'ACTIVAR_EMPLEADO' : 'DESACTIVAR_EMPLEADO',
      entidadAfectada: 'empleados',
      referenciaId: numero,
      ipOrigen: req.ip,
    })
  }
  return res.status(r.status).json(r.body)
})

// GET /api/empleados-activos — lista pública para el Kiosco
app.get('/api/empleados-activos', async (_req, res) => {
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

  try {
    const emp = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!emp) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })

    const tieneAsistencias = await prisma.asistencia.count({ where: { numeroEmpleado: numero } })
    if (tieneAsistencias > 0) {
      const desactivado = await prisma.empleado.update({
        where: { numeroEmpleado: numero },
        data: { estado: 'INACTIVO' },
      })
      await registrarAuditoria({
        administradorId: (req as any).admin?.id,
        accion: 'BAJA_LOGICA_EMPLEADO',
        entidadAfectada: 'empleados',
        referenciaId: numero,
        ipOrigen: req.ip,
      })
      return res.json({ mensaje: 'Empleado con historial: se realizó baja lógica (INACTIVO).', empleado: desactivado })
    }

    await prisma.empleado.delete({ where: { numeroEmpleado: numero } })
    await registrarAuditoria({
      administradorId: (req as any).admin?.id,
      accion: 'ELIMINAR_EMPLEADO',
      entidadAfectada: 'empleados',
      referenciaId: numero,
      ipOrigen: req.ip,
    })
    return res.json({ mensaje: 'Empleado eliminado del padrón correctamente.' })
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
      if (vistos.has(numero)) { errores.push({ fila: filaNum, numero, motivo: 'Número duplicado en Excel.' }); fallidos++; continue }
      vistos.add(numero)
      if (!nombre) { errores.push({ fila: filaNum, numero, motivo: 'Nombre vacío.' }); fallidos++; continue }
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
        if (estadoStr === 'ACTIVO' || estadoStr === 'INACTIVO') updateData.estado = estadoStr

        await prisma.empleado.upsert({
          where: { numeroEmpleado: numero },
          update: updateData,
          create: {
            numeroEmpleado: numero,
            nombreCompleto: nombre,
            sedeId,
            areaId,
            turnoId,
            estado: (estadoStr || 'ACTIVO') as any,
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

// GET /api/asistencias/hoy/:numero
app.get('/api/asistencias/hoy/:numero', async (req, res) => {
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

// POST /api/asistencias — registra asistencia con foto obligatoria
// foto se guarda en disco; fecha/hora las calcula el TRIGGER en RDS
app.post('/api/asistencias', async (req, res) => {
  const { numeroEmpleado, fotoBase64, tipo: tipoEnviado } = req.body as {
    numeroEmpleado?: string
    fotoBase64?: string
    tipo?: string
  }

  const numero = (numeroEmpleado || '').trim()
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })

  if (!fotoBase64 || typeof fotoBase64 !== 'string' || fotoBase64.trim().length < 100) {
    return res.status(400).json({ mensaje: 'No se puede registrar la asistencia sin fotografía.' })
  }
  if (!fotoBase64.startsWith('data:image/')) {
    return res.status(400).json({ mensaje: 'Formato de fotografía no válido.' })
  }

  // Un solo registro a la vez por empleado (doble toque / peticiones simultáneas)
  if (asistenciasEnProceso.has(numero)) {
    return res.status(429).json({ mensaje: 'Ya se está procesando un registro para este empleado. Espere un momento.' })
  }
  asistenciasEnProceso.add(numero)

  let fotoPath: string | null = null
  try {
    const empleado = await prisma.empleado.findUnique({
      where: { numeroEmpleado: numero },
      include: { turno: true },
    })
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })
    if (empleado.estado === 'INACTIVO')
      return res.status(403).json({ mensaje: 'El empleado está inactivo y no puede registrar asistencia.' })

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
          mensaje: `Ya se registró ${ultimo.tipoAsistencia} hace unos segundos. Espere ${espera} s antes del siguiente registro.`,
        })
      }
    }

    const tiposHoy = asistenciasHoy.map((a) => a.tipoAsistencia as string)
    const siguiente = determinarSiguienteEvento(tiposHoy)

    if (siguiente === 'JORNADA_COMPLETADA')
      return res.status(409).json({ mensaje: '¡Jornada completada!', siguiente })

    if (tipoEnviado && tipoEnviado !== siguiente)
      return res.status(400).json({
        mensaje: `Evento no permitido. Siguiente esperado: ${siguiente}`,
        siguiente,
      })

    if (tiposHoy.includes(siguiente))
      return res.status(409).json({ mensaje: `Ya existe registro de ${siguiente} para hoy.`, siguiente })

    const tipo = siguiente as TipoAsistencia
    const now = new Date()

    // Calcular puntualidad si el empleado tiene turno asignado
    let estatusPuntualidad: 'A_TIEMPO' | 'RETARDO' | 'SALIDA_ANTICIPADA' | 'NO_APLICA' = 'NO_APLICA'
    if (empleado.turno) {
      const turno = empleado.turno
      const { H: hActual, M: mActual } = partesLocales(now)
      const minutosActuales = hActual * 60 + mActual

      if (tipo === 'ENTRADA') {
        const hEntrada = (turno.horaEntrada as Date).getUTCHours()
        const mEntrada = (turno.horaEntrada as Date).getUTCMinutes()
        const minutosEntrada = hEntrada * 60 + mEntrada + turno.toleranciaMinutos
        estatusPuntualidad = minutosActuales <= minutosEntrada ? 'A_TIEMPO' : 'RETARDO'
      } else if (tipo === 'SALIDA') {
        const hSalida = (turno.horaSalida as Date).getUTCHours()
        const mSalida = (turno.horaSalida as Date).getUTCMinutes()
        const minutosSalida = hSalida * 60 + mSalida
        estatusPuntualidad = minutosActuales >= minutosSalida ? 'A_TIEMPO' : 'SALIDA_ANTICIPADA'
      } else {
        estatusPuntualidad = 'NO_APLICA'
      }
    }

    // Guardar foto en disco
    const base64Data = fotoBase64.replace(/^data:image\/\w+;base64,/, '')
    const fotoFilename = `${numero}_${Date.now()}.jpg`
    fotoPath = path.join(UPLOADS_DIR, fotoFilename)
    fs.writeFileSync(fotoPath, Buffer.from(base64Data, 'base64'))
    const rutaReferencia = `/uploads/asistencias/${fotoFilename}`

    // Transacción: Asistencia + Fotografia
    // NOTA: NO enviamos fecha ni hora — el trigger trg_asistencia_fecha_hora las calcula en RDS
    const resultado = await prisma.$transaction(async (tx) => {
      const asistencia = await tx.asistencia.create({
        data: {
          numeroEmpleado: numero,
          tipoAsistencia: tipo as any,
          estatusPuntualidad: estatusPuntualidad as any,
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
      mensaje: `Asistencia registrada: ${tipo}`,
      tipo,
      estatusPuntualidad,
      siguiente: determinarSiguienteEvento([...tiposHoy, tipo]),
      asistencia: resultado.asistencia,
      fotografiaId: resultado.fotografia.id,
      timestamp: resultado.asistencia.timestamp,
    })
  } catch (error: any) {
    if (error?.code === 'P2002')
      return res.status(409).json({ mensaje: 'Ya existe registro para ese evento hoy.' })
    console.error('[POST /api/asistencias] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al registrar asistencia.' })
  } finally {
    // Si la transacción falló, eliminar la foto huérfana del disco
    if (fotoPath) fs.rmSync(fotoPath, { force: true })
    asistenciasEnProceso.delete(numero)
  }
})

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
        select: {
          id: true,
          tipoAsistencia: true,
          estatusPuntualidad: true,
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
        },
      }),
    ])

    const mapped = data.map((a: any) => ({
      id: a.id,
      tipo: a.tipoAsistencia,
      estatusPuntualidad: a.estatusPuntualidad,
      fecha: fechaString(a.fecha),
      hora: horaString(a.hora),
      timestamp: a.timestamp,
      numeroEmpleado: a.empleado.numeroEmpleado,
      nombre: a.empleado.nombreCompleto,
      sede: a.empleado.sede?.nombre ?? null,
      area: a.empleado.area?.nombre ?? null,
      tieneFotografia: a.fotografias.length > 0,
      fotografiaId: a.fotografias[0]?.id ?? null,
    }))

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
      const start = d || h!; const end = h || d!
      const diff = Math.round((end.getTime() - start.getTime()) / 86400000) + 1
      if (diff > 31) return res.status(400).json({ mensaje: 'Periodo máximo 31 días.' })
      for (let i = 0; i < diff; i++)
        dias.push(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i)))
      whereBase.fecha = { gte: start, lte: end }
      nombreArchivo = `Asistencias_${sheetNameFromDate(start)}_a_${sheetNameFromDate(end)}.xlsx`
    } else {
      const now = new Date()
      const y = now.getFullYear(); const mo = now.getMonth() + 1
      const first = primerDiaMes(y, mo); const last = ultimoDiaMes(y, mo)
      const daysInMonth = last.getUTCDate()
      for (let day = 1; day <= daysInMonth; day++) dias.push(new Date(Date.UTC(y, mo - 1, day)))
      whereBase.fecha = { gte: first, lte: last }
      nombreArchivo = `Asistencias_${now.getFullYear()}-${String(mo).padStart(2, '0')}.xlsx`
    }

    const asistencias = await prisma.asistencia.findMany({
      where: whereBase,
      orderBy: [{ empleado: { numeroEmpleado: 'asc' } }, { hora: 'asc' }],
      select: {
        tipoAsistencia: true,
        estatusPuntualidad: true,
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

    const headers = ['Número de empleado', 'Nombre completo', 'Sede', 'Área', 'Tipo de asistencia', 'Estatus puntualidad', 'Fecha', 'Hora']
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
          fechaString(a.fecha as Date),
          horaString(a.hora as Date),
        ])
      }
      const ws = XLSX.utils.aoa_to_sheet(sheetData)
      ws['!cols'] = [{ wch: 18 }, { wch: 30 }, { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 12 }, { wch: 12 }]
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
  const { tipo } = req.body as { tipo?: string }
  if (!id) return res.status(400).json({ mensaje: 'Id requerido.' })
  if (!tipo) return res.status(400).json({ mensaje: 'Tipo requerido.' })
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
      detalle: { numeroEmpleado: existente.numeroEmpleado, de: existente.tipoAsistencia, a: nuevoTipo },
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
  if (!esUuid(id)) return res.status(404).json({ mensaje: 'Asistencia no encontrada.' })
  try {
    const existente = await prisma.asistencia.findUnique({
      where: { id },
      select: { id: true, numeroEmpleado: true, fecha: true, tipoAsistencia: true },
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

// POST /api/admin/login
app.post('/api/admin/login', async (req, res) => {
  const { usuario, password } = req.body as { usuario?: string; password?: string }
  if (!usuario?.trim() || !password?.trim())
    return res.status(400).json({ mensaje: 'Ingrese usuario y contraseña.' })

  const claveIntentos = `${req.ip}|${usuario.trim().toLowerCase()}`
  const bloqueoMs = loginBloqueado(claveIntentos)
  if (bloqueoMs > 0) {
    return res.status(429).json({
      mensaje: `Demasiados intentos fallidos. Intente de nuevo en ${Math.ceil(bloqueoMs / 60000)} min.`,
    })
  }

  try {
    const admin = await prisma.administrador.findUnique({ where: { username: usuario.trim() } })
    if (!admin) {
      registrarFalloLogin(claveIntentos)
      return res.status(401).json({ mensaje: 'Usuario o contraseña incorrectos.' })
    }
    if (!admin.activo) return res.status(403).json({ mensaje: 'La cuenta está desactivada.' })

    const ok = await bcrypt.compare(password, admin.passwordHash)
    if (!ok) {
      registrarFalloLogin(claveIntentos)
      return res.status(401).json({ mensaje: 'Usuario o contraseña incorrectos.' })
    }
    fallosLogin.delete(claveIntentos)

    const token = jwt.sign({ id: admin.id, usuario: admin.username, rol: admin.rol }, JWT_SECRET, { expiresIn: '8h' })
    await registrarAuditoria({
      administradorId: admin.id,
      accion: 'LOGIN',
      entidadAfectada: 'administradores',
      referenciaId: admin.id,
      ipOrigen: req.ip,
    })
    return res.json({ token, usuario: admin.username, rol: admin.rol })
  } catch (error) {
    console.error('[POST /api/admin/login] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al iniciar sesión.' })
  }
})

// GET /api/admin/me
app.get('/api/admin/me', autenticarAdmin, (req, res) => {
  return res.json({ admin: (req as any).admin })
})

// POST /api/admin/registro — alta de nuevo administrador con código
app.post('/api/admin/registro', async (req, res) => {
  const { usuario, password, authorizationCode } = req.body as {
    usuario?: string
    password?: string
    authorizationCode?: string
  }

  if (authorizationCode?.trim() !== CODIGO_REGISTRO_ADMIN)
    return res.status(403).json({ mensaje: 'Código de autorización inválido.' })

  const u = (usuario || '').trim()
  const p = (password || '').trim()
  if (!u || !p) return res.status(400).json({ mensaje: 'Usuario y contraseña son requeridos.' })
  if (!passwordSegura(p)) return res.status(400).json({ mensaje: PASSWORD_REGLA })

  try {
    const existe = await prisma.administrador.findUnique({ where: { username: u } })
    if (existe) return res.status(409).json({ mensaje: 'El usuario ya existe.' })

    const hash = await bcrypt.hash(p, 10)
    const nuevo = await prisma.administrador.create({
      data: { username: u, passwordHash: hash, nombre: u, rol: 'ADMIN' },
      select: { id: true, username: true, rol: true },
    })
    await registrarAuditoria({
      administradorId: nuevo.id,
      accion: 'REGISTRO_ADMIN',
      entidadAfectada: 'administradores',
      referenciaId: nuevo.id,
      detalle: { username: nuevo.username, rol: nuevo.rol },
      ipOrigen: req.ip,
    })
    return res.status(201).json(nuevo)
  } catch (error) {
    console.error('[POST /api/admin/registro] error:', error)
    return res.status(500).json({ mensaje: 'Error al registrar administrador.' })
  }
})

// PUT /api/admin/password — cambio de contraseña
app.put('/api/admin/password', autenticarAdmin, async (req, res) => {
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

    const hash = await bcrypt.hash(newPassword, 10)
    await prisma.administrador.update({ where: { id: adminId }, data: { passwordHash: hash } })
    await registrarAuditoria({
      administradorId: adminId,
      accion: 'CAMBIO_PASSWORD',
      entidadAfectada: 'administradores',
      referenciaId: adminId,
      ipOrigen: req.ip,
    })
    return res.json({ mensaje: 'Contraseña actualizada correctamente.' })
  } catch (error) {
    console.error('[PUT /api/admin/password] error:', error)
    return res.status(500).json({ mensaje: 'Error al actualizar contraseña.' })
  }
})

// ============================================================
// 6. HEALTH CHECK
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
