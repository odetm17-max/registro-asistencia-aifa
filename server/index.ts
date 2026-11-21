import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import multer from 'multer'
import * as XLSX from 'xlsx'
import { PrismaClient, Prisma } from '../src/generated/prisma/client.js'
import { getTodayDate, horaLocalMexico, horaString, fechaString, parseLocalDate, primerDiaMes, ultimoDiaMes } from './fechas.js'

const app = express()
const prisma = new PrismaClient()
const PORT = 3001
// JWT_SECRET es obligatoria: no hay valor de respaldo en el codigo.
const JWT_SECRET = process.env.JWT_SECRET ?? ''
if (!JWT_SECRET) {
  console.error('ERROR: no se encontro la variable de entorno JWT_SECRET.')
  console.error('Agrega JWT_SECRET=<valor secreto> al archivo .env y vuelve a iniciar el servidor.')
  process.exit(1)
}

app.use(cors())
app.use(express.json({ limit: '10mb' }))

const SECUENCIA = ['ENTRADA', 'SALIDA_A_COMIDA', 'REGRESO_DE_COMIDA', 'SALIDA'] as const
type TipoAsistencia = (typeof SECUENCIA)[number]

function determinarSiguienteEvento(eventosHoy: string[]): TipoAsistencia | 'JORNADA_COMPLETADA' {
  if (eventosHoy.length === 0) return 'ENTRADA'
  if (eventosHoy.length === 1) return 'SALIDA_A_COMIDA'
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
  // No duplicados y es prefijo exacto
  return new Set(tipos).size === tipos.length
}


// GET /api/empleados/:numero — consulta por número de empleado
app.get('/api/empleados/:numero', async (req, res) => {
  const numero = (req.params.numero || '').trim()

  if (!numero) {
    return res.status(400).json({ mensaje: 'Número de empleado requerido.' })
  }

  try {
    const empleado = await prisma.empleado.findUnique({
      where: { numeroEmpleado: numero },
      select: {
        numeroEmpleado: true,
        nombre: true,
        sede: true,
        area: true,
        estado: true,
        fechaRegistro: true,
      },
    })

    if (!empleado) {
      return res.status(404).json({
        mensaje: 'Empleado no encontrado. Verifique el número de empleado.',
      })
    }

    // Si está INACTIVO también se devuelven datos + estado para que frontend muestre mensaje
    return res.json(empleado)
  } catch (error) {
    console.error('[GET /api/empleados/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar empleado.' })
  }
})

// POST /api/empleados/registro — registro público directo (sin JWT, crea al empleado como INACTIVO)
app.post('/api/empleados/registro', async (req, res) => {
  const { numeroEmpleado, nombre, sede, area } = req.body as {
    numeroEmpleado?: string
    nombre?: string
    sede?: string
    area?: string
  }

  const numero = (numeroEmpleado || '').trim()
  const nom = (nombre || '').trim()
  const sd = (sede || '').trim()
  const ar = (area || '').trim()

  if (!numero || !nom || !sd || !ar) {
    return res.status(400).json({ mensaje: 'Número, nombre, sede y área son requeridos.' })
  }

  try {
    const existente = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (existente) {
      return res.status(409).json({ mensaje: 'El número de empleado ya existe.' })
    }

    const nuevo = await prisma.empleado.create({
      data: {
        numeroEmpleado: numero,
        nombre: nom,
        sede: sd,
        area: ar,
        estado: 'INACTIVO' as any,
      },
      select: {
        numeroEmpleado: true,
        nombre: true,
        sede: true,
        area: true,
        estado: true,
        fechaRegistro: true,
      },
    })
    return res.status(201).json(nuevo)
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ mensaje: 'El número de empleado ya existe.' })
    }
    console.error('[POST /api/empleados/registro] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al registrar empleado.' })
  }
})

// GET /api/empleados — lista y búsqueda (protegido)
app.get('/api/empleados', autenticarAdmin, async (req, res) => {
  try {
    const q = ((req.query.q as string) || '').trim()
    const where = q
      ? {
          OR: [
            { numeroEmpleado: { contains: q, mode: 'insensitive' as const } },
            { nombre: { contains: q, mode: 'insensitive' as const } },
          ],
        }
      : {}
    const empleados = await prisma.empleado.findMany({
      where,
      orderBy: { numeroEmpleado: 'asc' },
      select: {
        numeroEmpleado: true,
        nombre: true,
        sede: true,
        area: true,
        estado: true,
        fechaRegistro: true,
      },
    })
    return res.json(empleados)
  } catch (error) {
    console.error('[GET /api/empleados] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al listar empleados.' })
  }
})

// POST /api/empleados — registrar empleado (protegido)
app.post('/api/empleados', autenticarAdmin, async (req, res) => {
  const { numeroEmpleado, nombre, sede, area, estado } = req.body as {
    numeroEmpleado?: string
    nombre?: string
    sede?: string
    area?: string
    estado?: string
  }

  const numero = (numeroEmpleado || '').trim()
  const nom = (nombre || '').trim()
  const sd = (sede || '').trim()
  const ar = (area || '').trim()
  const est = (estado || 'ACTIVO').trim().toUpperCase()

  if (!numero || !nom || !sd || !ar) {
    return res.status(400).json({ mensaje: 'Número, nombre, sede y área son requeridos.' })
  }
  if (est !== 'ACTIVO' && est !== 'INACTIVO') {
    return res.status(400).json({ mensaje: 'Estado debe ser ACTIVO o INACTIVO.' })
  }

  try {
    const nuevo = await prisma.empleado.create({
      data: {
        numeroEmpleado: numero,
        nombre: nom,
        sede: sd,
        area: ar,
        estado: est as any,
      },
      select: {
        numeroEmpleado: true,
        nombre: true,
        sede: true,
        area: true,
        estado: true,
        fechaRegistro: true,
      },
    })
    return res.status(201).json(nuevo)
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ mensaje: 'El número de empleado ya existe.' })
    }
    console.error('[POST /api/empleados] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al crear empleado.' })
  }
})

// PUT /api/empleados/:numero — editar empleado (protegido)
app.put('/api/empleados/:numero', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  const { nombre, sede, area, estado } = req.body as {
    nombre?: string
    sede?: string
    area?: string
    estado?: string
  }

  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })

  const updates: any = {}
  if (nombre !== undefined) {
    if (!nombre.trim()) return res.status(400).json({ mensaje: 'Nombre no puede estar vacío.' })
    updates.nombre = nombre.trim()
  }
  if (sede !== undefined) {
    if (!sede.trim()) return res.status(400).json({ mensaje: 'Sede no puede estar vacía.' })
    updates.sede = sede.trim()
  }
  if (area !== undefined) {
    if (!area.trim()) return res.status(400).json({ mensaje: 'Área no puede estar vacía.' })
    updates.area = area.trim()
  }
  if (estado !== undefined) {
    const est = estado.trim().toUpperCase()
    if (est !== 'ACTIVO' && est !== 'INACTIVO') return res.status(400).json({ mensaje: 'Estado debe ser ACTIVO o INACTIVO.' })
    updates.estado = est
  }

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ mensaje: 'No hay campos para actualizar.' })
  }

  try {
    const existente = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!existente) return res.status(404).json({ mensaje: 'Empleado no encontrado. Verifique el número de empleado.' })

    const actualizado = await prisma.empleado.update({
      where: { numeroEmpleado: numero },
      data: updates,
      select: {
        numeroEmpleado: true,
        nombre: true,
        sede: true,
        area: true,
        estado: true,
        fechaRegistro: true,
      },
    })
    return res.json(actualizado)
  } catch (error) {
    console.error('[PUT /api/empleados/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al editar empleado.' })
  }
})

// Cliente transaccional de Prisma: el mismo API de modelo, pero dentro de prisma.$transaction.
type ClientePrisma = PrismaClient | Prisma.TransactionClient

// Error que ya trae la respuesta HTTP resuelta. Al lanzarse dentro de un
// $transaction provoca el rollback y se convierte en la respuesta final.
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

// La unica P2002 posible al crear una solicitud es el indice unico parcial
// "SolicitudActivacion_pendiente_unico" (es el unico indice unico de la tabla).
function esSolicitudPENDIENTEDuplicada(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { code?: string }).code === 'P2002'
}

// Única lógica de activación/desactivación de empleados.
// La usan tanto PATCH /api/empleados/:numero/estado como la resolución de solicitudes.
// Si se pasa `db`, las escrituras se hacen dentro de la transacción del llamador.
async function cambiarEstadoEmpleado(numero: string, estado: string, db: ClientePrisma = prisma) {
  const est = estado.trim().toUpperCase()
  if (est !== 'ACTIVO' && est !== 'INACTIVO') {
    return { status: 400, body: { mensaje: 'Estado debe ser ACTIVO o INACTIVO.' } } as const
  }
  try {
    const existente = await db.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!existente) {
      return { status: 404, body: { mensaje: 'Empleado no encontrado. Verifique el número de empleado.' } } as const
    }
    if (existente.estado === est) {
      return { status: 200, body: existente } as const
    }
    const actualizado = await db.empleado.update({
      where: { numeroEmpleado: numero },
      data: { estado: est as any },
      select: {
        numeroEmpleado: true,
        nombre: true,
        sede: true,
        area: true,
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

// PATCH /api/empleados/:numero/estado — activar/desactivar (protegido)
app.patch('/api/empleados/:numero/estado', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  const { estado } = req.body as { estado?: string }

  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })
  if (!estado) return res.status(400).json({ mensaje: 'Estado requerido.' })

  const r = await cambiarEstadoEmpleado(numero, estado)
  return res.status(r.status).json(r.body)
})

// GET /api/empleados-activos — lista pública de empleados activos para el Kiosco
app.get('/api/empleados-activos', async (_req, res) => {
  try {
    const empleados = await prisma.empleado.findMany({
      where: { estado: 'ACTIVO' as any },
      orderBy: { numeroEmpleado: 'asc' },
      select: {
        numeroEmpleado: true,
        nombre: true,
        sede: true,
        area: true,
        estado: true,
        fechaRegistro: true,
      },
    })
    return res.json(empleados)
  } catch (error) {
    console.error('[GET /api/empleados-activos] error:', error)
    return res.status(500).json({ mensaje: 'Error al listar empleados activos.' })
  }
})

// DELETE /api/empleados/:numero — eliminación o baja lógica según historial (protegido)
app.delete('/api/empleados/:numero', autenticarAdmin, async (req, res) => {
  const numero = (req.params.numero || '').trim()
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })

  try {
    const emp = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!emp) return res.status(404).json({ mensaje: 'Empleado no encontrado.' })

    const asistenciasCount = await prisma.asistencia.count({ where: { empleadoId: emp.id } })
    if (asistenciasCount > 0) {
      // RN-01.4 / RN-01.5: Desactivación lógica si tiene registros históricos
      const desactivado = await prisma.empleado.update({
        where: { numeroEmpleado: numero },
        data: { estado: 'INACTIVO' as any },
      })
      return res.json({ mensaje: 'Empleado con historial: se realizó baja lógica (INACTIVO).', empleado: desactivado })
    }

    await prisma.empleado.delete({ where: { numeroEmpleado: numero } })
    return res.json({ mensaje: 'Empleado eliminado del padrón correctamente.' })
  } catch (error) {
    console.error('[DELETE /api/empleados/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error al eliminar empleado.' })
  }
})

// POST /api/solicitudes-activacion — solicitud pública de un empleado INACTIVO
// El empleado NO puede activarse a sí mismo: solo deja la solicitud.
app.post('/api/solicitudes-activacion', async (req, res) => {
  const { numeroEmpleado } = req.body as { numeroEmpleado?: string }
  const numero = (numeroEmpleado || '').trim()
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })

  try {
    const empleado = await prisma.empleado.findUnique({
      where: { numeroEmpleado: numero },
      select: { id: true, numeroEmpleado: true, estado: true },
    })
    if (!empleado) {
      return res.status(404).json({ mensaje: 'Empleado no encontrado. Verifique el número de empleado.' })
    }

    if (empleado.estado === 'ACTIVO') {
      return res.status(409).json({ mensaje: 'El empleado ya se encuentra activo.' })
    }

    const pendiente = await prisma.solicitudActivacion.findFirst({
      where: { empleadoId: empleado.id, estado: 'PENDIENTE' },
      select: { id: true },
    })
    if (pendiente) {
      return res.status(409).json({ mensaje: 'Ya existe una solicitud de activación pendiente para este empleado.' })
    }

    const solicitud = await prisma.solicitudActivacion.create({
      data: { empleadoId: empleado.id },
      select: { id: true, estado: true, fechaSolicitud: true, fechaAtencion: true },
    })
    return res.status(201).json(solicitud)
  } catch (error) {
    // Carrera: dos peticiones simultaneas pasaron ambas el findFirst, pero el indice
    // unico parcial "SolicitudActivacion_pendiente_unico" rejects la segunda.
    if (esSolicitudPENDIENTEDuplicada(error)) {
      return res.status(409).json({ mensaje: 'Ya existe una solicitud de activación pendiente para este empleado.' })
    }
    console.error('[POST /api/solicitudes-activacion] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al enviar la solicitud.' })
  }
})

// GET /api/solicitudes-activacion — listar pendientes (protegido)
app.get('/api/solicitudes-activacion', autenticarAdmin, async (_req, res) => {
  try {
    const solicitudes = await prisma.solicitudActivacion.findMany({
      where: { estado: 'PENDIENTE' },
      orderBy: { fechaSolicitud: 'asc' },
      select: {
        id: true,
        estado: true,
        fechaSolicitud: true,
        fechaAtencion: true,
        empleado: {
          select: {
            numeroEmpleado: true,
            nombre: true,
            sede: true,
            area: true,
            estado: true,
          },
        },
      },
    })
    return res.json(
      solicitudes.map((s) => ({
        id: s.id,
        estado: s.estado,
        fechaSolicitud: s.fechaSolicitud,
        fechaAtencion: s.fechaAtencion,
        numeroEmpleado: s.empleado.numeroEmpleado,
        nombre: s.empleado.nombre,
        sede: s.empleado.sede,
        area: s.empleado.area,
        estadoEmpleado: s.empleado.estado,
      })),
    )
  } catch (error) {
    console.error('[GET /api/solicitudes-activacion] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al listar solicitudes.' })
  }
})

// PATCH /api/solicitudes-activacion/:id/activar — activa el empleado y marca ATENDIDA (protegido)
app.patch('/api/solicitudes-activacion/:id/activar', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  if (!id) return res.status(400).json({ mensaje: 'Id de solicitud requerido.' })

  try {
    const solicitud = await prisma.solicitudActivacion.findUnique({
      where: { id },
      select: { id: true, estado: true, empleado: { select: { numeroEmpleado: true } } },
    })
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada.' })
    if (solicitud.estado !== 'PENDIENTE') {
      return res.status(409).json({ mensaje: 'La solicitud ya fue atendida.' })
    }

    // Reutiliza la logica de activacion existente. Empleado INACTIVO -> ACTIVO y
    // solicitud PENDIENTE -> ATENDIDA se aplican en una sola transaccion: si
    // cualquiera de las dos falla, Prisma hace rollback y no queda ninguna aplicada.
    const resultado = await prisma.$transaction(async (tx) => {
      const cambio = await cambiarEstadoEmpleado(solicitud.empleado.numeroEmpleado, 'ACTIVO', tx)
      if (cambio.status !== 200) {
        throw new HttpError(cambio.status, cambio.body)
      }

      const actualizada = await tx.solicitudActivacion.update({
        where: { id },
        data: { estado: 'ATENDIDA', fechaAtencion: new Date() },
        select: { id: true, estado: true, fechaSolicitud: true, fechaAtencion: true },
      })
      return { solicitud: actualizada, empleado: cambio.body }
    })
    return res.json(resultado)
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json(error.body)
    }
    console.error('[PATCH /api/solicitudes-activacion/:id/activar] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al activar el empleado.' })
  }
})

// PATCH /api/solicitudes-activacion/:id/cerrar — marca RECHAZADA sin tocar el empleado (protegido)
app.patch('/api/solicitudes-activacion/:id/cerrar', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  if (!id) return res.status(400).json({ mensaje: 'Id de solicitud requerido.' })

  try {
    const solicitud = await prisma.solicitudActivacion.findUnique({ where: { id }, select: { id: true, estado: true } })
    if (!solicitud) return res.status(404).json({ mensaje: 'Solicitud no encontrada.' })
    if (solicitud.estado !== 'PENDIENTE') {
      return res.status(409).json({ mensaje: 'La solicitud ya fue atendida.' })
    }

    const actualizada = await prisma.solicitudActivacion.update({
      where: { id },
      data: { estado: 'RECHAZADA', fechaAtencion: new Date() },
      select: { id: true, estado: true, fechaSolicitud: true, fechaAtencion: true },
    })
    return res.json(actualizada)
  } catch (error) {
    console.error('[PATCH /api/solicitudes-activacion/:id/cerrar] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al cerrar la solicitud.' })
  }
})

// POST /api/empleados/importar — importación desde Excel (protegido)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = file.originalname.toLowerCase().endsWith('.xlsx') || file.originalname.toLowerCase().endsWith('.xls')
    const mimeOk =
      file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      file.mimetype === 'application/vnd.ms-excel' ||
      file.mimetype === 'application/octet-stream'
    // Aceptar si extensión es correcta, mimetype puede variar según navegador
    if (ok || mimeOk) cb(null, true)
    else cb(new Error('Formato no válido. Solo .xlsx y .xls'))
  },
})

app.post('/api/empleados/importar', autenticarAdmin, (req, res, next) => {
  upload.single('file')(req as any, res as any, (err: any) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ mensaje: 'Archivo demasiado grande. Máximo 5 MB.' })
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

    if (rows.length === 0) return res.status(400).json({ mensaje: 'Excel vacío.' })
    if (rows.length === 1) return res.status(400).json({ mensaje: 'Excel vacío. Solo contiene cabecera.' })

    const header = (rows[0] as any[]).map((h) => String(h).trim())
    const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()

    const headersNorm = header.map(norm)
    const idxNumero = headersNorm.findIndex((h) => h === 'numero de empleado')
    const idxNombre = headersNorm.findIndex((h) => h === 'nombre completo' || h === 'nombre')
    const idxSede = headersNorm.findIndex((h) => h === 'sede')
    const idxArea = headersNorm.findIndex((h) => h === 'area')
    const idxEstado = headersNorm.findIndex((h) => h === 'estado' || h === 'estado (activo/inactivo)')
    const tieneColumnaEstado = idxEstado !== -1

    if (idxNumero === -1) return res.status(400).json({ mensaje: 'Falta columna obligatoria: Número de empleado.' })
    if (idxNombre === -1) return res.status(400).json({ mensaje: 'Falta columna obligatoria: Nombre completo.' })
    if (idxSede === -1) return res.status(400).json({ mensaje: 'Falta columna obligatoria: Sede.' })
    if (idxArea === -1) return res.status(400).json({ mensaje: 'Falta columna obligatoria: Área.' })

    const vistos = new Set<string>()
    let creados = 0
    let actualizados = 0
    const errores: { fila: number; numero: string; motivo: string }[] = []
    const detallesParaGuardar: { numeroEmpleado: string; empleadoId: string | null; tipo: 'CREADO' | 'ACTUALIZADO'; datosAnteriores: any }[] = []
    let total = 0

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i] as any[]
      const isEmpty = row.every((c) => String(c).trim() === '')
      if (isEmpty) continue
      total++

      const filaNum = i + 1
      const numeroRaw = row[idxNumero]
      const nombreRaw = row[idxNombre]
      const sedeRaw = row[idxSede]
      const areaRaw = row[idxArea]
      const estadoRaw = tieneColumnaEstado ? row[idxEstado] : ''

      const numero = String(numeroRaw ?? '').trim()
      const nombre = String(nombreRaw ?? '').trim()
      const sede = String(sedeRaw ?? '').trim()
      const area = String(areaRaw ?? '').trim()
      const estadoStr = String(estadoRaw ?? '').trim().toUpperCase()

      if (!numero) {
        errores.push({ fila: filaNum, numero: '', motivo: 'Número de empleado vacío.' })
        continue
      }
      if (vistos.has(numero)) {
        errores.push({ fila: filaNum, numero, motivo: 'Número duplicado dentro del Excel.' })
        continue
      }
      vistos.add(numero)

      if (!nombre) {
        errores.push({ fila: filaNum, numero, motivo: 'Nombre vacío.' })
        continue
      }
      if (!sede) {
        errores.push({ fila: filaNum, numero, motivo: 'Sede vacía.' })
        continue
      }
      if (!area) {
        errores.push({ fila: filaNum, numero, motivo: 'Área vacía.' })
        continue
      }
      if (tieneColumnaEstado && estadoStr && estadoStr !== 'ACTIVO' && estadoStr !== 'INACTIVO') {
        errores.push({ fila: filaNum, numero, motivo: 'Estado inválido. Debe ser ACTIVO o INACTIVO.' })
        continue
      }

      try {
        const existente = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
        const datosAnteriores = existente
          ? { nombre: existente.nombre, sede: existente.sede, area: existente.area, estado: existente.estado }
          : null
        const updates: { nombre: string; sede: string; area: string; estado?: 'ACTIVO' | 'INACTIVO' } = { nombre, sede, area }
        if (tieneColumnaEstado && (estadoStr === 'ACTIVO' || estadoStr === 'INACTIVO')) {
          updates.estado = estadoStr
        }
        const resultado = await prisma.empleado.upsert({
          where: { numeroEmpleado: numero },
          update: updates,
          create: { numeroEmpleado: numero, nombre, sede, area, estado: (estadoStr || 'ACTIVO') as any },
        })
        if (existente) {
          actualizados++
          detallesParaGuardar.push({ numeroEmpleado: numero, empleadoId: resultado.id, tipo: 'ACTUALIZADO', datosAnteriores })
        } else {
          creados++
          detallesParaGuardar.push({ numeroEmpleado: numero, empleadoId: resultado.id, tipo: 'CREADO', datosAnteriores: null })
        }
      } catch {
        errores.push({ fila: filaNum, numero, motivo: 'Error al guardar en base de datos.' })
      }
    }

    if (total === 0) return res.status(400).json({ mensaje: 'Excel vacío. No hay filas para procesar.' })

    // Guardar snapshot de la importación solo si hubo al menos un cambio válido, y de forma consistente
    let importacionId: string | null = null
    if (detallesParaGuardar.length > 0) {
      try {
        const adminId = (req as any).admin?.id || null
        const importacion = await prisma.importacion.create({
          data: {
            adminId,
            total,
            creados,
            actualizados,
            detalles: {
              create: detallesParaGuardar.map((d) => ({
                numeroEmpleado: d.numeroEmpleado,
                empleadoId: d.empleadoId,
                tipo: d.tipo as any,
                datosAnteriores: d.datosAnteriores as any,
              })),
            },
          },
        })
        importacionId = importacion.id
      } catch (e) {
        console.error('[POST /api/empleados/importar] error al guardar snapshot:', e)
        // No fallar la importación por error de snapshot, pero no se podrá deshacer
      }
    }

    return res.json({ total, creados, actualizados, errores, erroresCount: errores.length, importacionId })
  } catch (error) {
    console.error('[POST /api/empleados/importar] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al importar.' })
  }
})

// POST /api/empleados/importar/deshacer — deshacer última importación (protegido, solo la más reciente)
app.post('/api/empleados/importar/deshacer', autenticarAdmin, async (req, res) => {
  try {
    const ultima = await prisma.importacion.findFirst({
      orderBy: { createdAt: 'desc' },
      include: { detalles: true },
    })

    if (!ultima) {
      return res.status(400).json({ mensaje: 'No hay importación para deshacer.' })
    }

    if (ultima.deshecha) {
      return res.status(400).json({ mensaje: 'La última importación ya fue deshecha. Solo la importación más reciente puede deshacerse y ya no está disponible.' })
    }

    // Verificar que es la última (ya lo es por orderBy) y no está deshecha
    // Si hay otra importación más reciente deshecha=false, esta es la última; si la última está deshecha, no hay nada que deshacer

    let revertidos = 0
    const noRevertidos: { numero: string; motivo: string }[] = []

    for (const det of ultima.detalles) {
      try {
        if (det.tipo === 'CREADO') {
          // También buscar por numero por si el id cambió
          const emp = await prisma.empleado.findUnique({ where: { numeroEmpleado: det.numeroEmpleado } })
          if (!emp) {
            // Ya no existe, contar como revertido (ya estaba borrado)
            revertidos++
            continue
          }
          const tieneAsistencias = await prisma.asistencia.findFirst({ where: { empleadoId: emp.id } })
          if (tieneAsistencias) {
            noRevertidos.push({ numero: det.numeroEmpleado, motivo: 'No se puede eliminar porque tiene asistencias registradas. Se deja intacto.' })
            continue
          }
          await prisma.empleado.delete({ where: { numeroEmpleado: det.numeroEmpleado } })
          revertidos++
        } else if (det.tipo === 'ACTUALIZADO') {
          const datos: any = det.datosAnteriores as any
          if (!datos) {
            noRevertidos.push({ numero: det.numeroEmpleado, motivo: 'No hay datos anteriores para restaurar.' })
            continue
          }
          const emp = await prisma.empleado.findUnique({ where: { numeroEmpleado: det.numeroEmpleado } })
          if (!emp) {
            noRevertidos.push({ numero: det.numeroEmpleado, motivo: 'Empleado ya no existe, no se puede restaurar.' })
            continue
          }
          await prisma.empleado.update({
            where: { numeroEmpleado: det.numeroEmpleado },
            data: {
              nombre: datos.nombre,
              sede: datos.sede,
              area: datos.area,
              estado: datos.estado,
            },
          })
          revertidos++
        }
      } catch (e: any) {
        // Si es por Restrict, reportar
        if (e?.code === 'P2003') {
          noRevertidos.push({ numero: det.numeroEmpleado, motivo: 'No se puede eliminar porque tiene asistencias. Se deja intacto.' })
        } else {
          noRevertidos.push({ numero: det.numeroEmpleado, motivo: 'Error al revertir.' })
        }
      }
    }

    // Marcar como deshecha
    await prisma.importacion.update({ where: { id: ultima.id }, data: { deshecha: true } })

    return res.json({
      mensaje: `Deshacer completado. Revertidos: ${revertidos}, No revertidos: ${noRevertidos.length}`,
      revertidos,
      noRevertidos,
      importacionId: ultima.id,
    })
  } catch (error) {
    console.error('[POST /api/empleados/importar/deshacer] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al deshacer.' })
  }
})

// GET /api/asistencias/hoy/:numero — eventos de hoy para determinar siguiente
app.get('/api/asistencias/hoy/:numero', async (req, res) => {
  const numero = (req.params.numero || '').trim()
  if (!numero) return res.status(400).json({ mensaje: 'Número de empleado requerido.' })
  try {
    const empleado = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!empleado) return res.status(404).json({ mensaje: 'Empleado no encontrado. Verifique el número de empleado.' })

    const hoy = getTodayDate()
    const asistencias = await prisma.asistencia.findMany({
      where: { empleadoId: empleado.id, fecha: hoy },
      orderBy: { timestamp: 'asc' },
      select: { tipo: true, fecha: true, hora: true, timestamp: true },
    })

    const tipos = asistencias.map((a) => a.tipo as string)
    const siguiente = determinarSiguienteEvento(tipos)

    return res.json({ eventos: tipos, siguiente, asistencias })
  } catch (error) {
    console.error('[GET /api/asistencias/hoy/:numero] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar asistencias.' })
  }
})

// POST /api/asistencias — registra asistencia con foto obligatoria y fecha/hora servidor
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

  // Validación básica de data URL
  if (!fotoBase64.startsWith('data:image/')) {
    return res.status(400).json({ mensaje: 'Formato de fotografía no válido.' })
  }

  try {
    const empleado = await prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
    if (!empleado) {
      return res.status(404).json({ mensaje: 'Empleado no encontrado. Verifique el número de empleado.' })
    }
    if (empleado.estado === 'INACTIVO') {
      return res.status(403).json({ mensaje: 'El empleado se encuentra inactivo y no puede registrar asistencia.' })
    }

    const hoy = getTodayDate()
    const asistenciasHoy = await prisma.asistencia.findMany({
      where: { empleadoId: empleado.id, fecha: hoy },
      orderBy: { timestamp: 'asc' },
      select: { tipo: true },
    })

    const tiposHoy = asistenciasHoy.map((a) => a.tipo as string)
    const siguiente = determinarSiguienteEvento(tiposHoy)

    if (siguiente === 'JORNADA_COMPLETADA') {
      return res.status(409).json({ mensaje: '¡Jornada completada!', siguiente })
    }

    // Si el cliente envió tipo, validar que coincida con el siguiente esperado
    if (tipoEnviado && tipoEnviado !== siguiente) {
      return res.status(400).json({
        mensaje: `Evento no permitido. Siguiente evento esperado: ${siguiente}`,
        siguiente,
      })
    }

    const tipo = siguiente as TipoAsistencia
    const now = new Date()

    // Evitar duplicado por unique constraint (empleadoId+fecha+tipo)
    const existente = tiposHoy.includes(tipo)
    if (existente) {
      return res.status(409).json({ mensaje: `Ya existe registro de ${tipo} para hoy.`, siguiente })
    }

    // Transacción: crear Asistencia + Fotografia con fecha/hora del servidor
    // fecha (DATE) y hora (TIME) = reloj de pared de México; timestamp = instante real
    const resultado = await prisma.$transaction(async (tx) => {
      const asistencia = await tx.asistencia.create({
        data: {
          empleadoId: empleado.id,
          tipo: tipo as any,
          fecha: hoy,
          hora: horaLocalMexico(now),
          timestamp: now,
        },
      })

      const fotografia = await tx.fotografia.create({
        data: {
          asistenciaId: asistencia.id,
          data: fotoBase64,
          mimeType: 'image/jpeg',
        },
      })

      return { asistencia, fotografia }
    })

    return res.status(201).json({
      mensaje: `Asistencia registrada: ${tipo}`,
      tipo,
      siguiente: determinarSiguienteEvento([...tiposHoy, tipo]),
      asistencia: resultado.asistencia,
      fotografiaId: resultado.fotografia.id,
      timestamp: resultado.asistencia.timestamp,
    })
  } catch (error: any) {
    // Prisma unique violation
    if (error?.code === 'P2002') {
      return res.status(409).json({ mensaje: 'Ya existe registro para ese evento hoy.' })
    }
    console.error('[POST /api/asistencias] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al registrar asistencia.' })
  }
})

// GET /api/asistencias — reportador con filtros, paginación y orden (protegido)
app.get('/api/asistencias', autenticarAdmin, async (req, res) => {
  try {
    const { fecha, desde, hasta, mes, q, sede, area, tipo, page, limit } = req.query as any

    const pageNum = Math.max(1, parseInt(page as string) || 1)
    const limitNum = Math.min(50, Math.max(1, parseInt(limit as string) || 20))
    const skip = (pageNum - 1) * limitNum

    const where: any = {}

    // Filtros fecha / periodo / mes — por defecto hoy si no hay ningún filtro
    const hasOtherFilter = q || sede || area || tipo

    if (fecha) {
      const dia = parseLocalDate(fecha as string)
      if (dia) where.fecha = dia
    } else if (desde || hasta) {
      where.fecha = {}
      if (desde) {
        const d = parseLocalDate(desde as string)
        if (d) where.fecha.gte = d
      }
      if (hasta) {
        const h = parseLocalDate(hasta as string)
        if (h) where.fecha.lte = h
      }
      if (Object.keys(where.fecha).length === 0) delete where.fecha
    } else if (mes) {
      const m = String(mes)
      const [y, mo] = m.split('-').map(Number)
      if (y && mo) {
        where.fecha = { gte: primerDiaMes(y, mo), lte: ultimoDiaMes(y, mo) }
      }
    } else if (!hasOtherFilter) {
      // Por defecto hoy
      where.fecha = getTodayDate()
    }

    if (tipo && ['ENTRADA', 'SALIDA_A_COMIDA', 'REGRESO_DE_COMIDA', 'SALIDA'].includes(String(tipo))) {
      where.tipo = String(tipo)
    }

    const empleadoWhere: any = {}
    if (q) {
      const qq = String(q).trim()
      empleadoWhere.OR = [
        { numeroEmpleado: { contains: qq, mode: 'insensitive' } },
        { nombre: { contains: qq, mode: 'insensitive' } },
      ]
    }
    if (sede) empleadoWhere.sede = { contains: String(sede), mode: 'insensitive' }
    if (area) empleadoWhere.area = { contains: String(area), mode: 'insensitive' }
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
          tipo: true,
          fecha: true,
          hora: true,
          timestamp: true,
          empleado: { select: { numeroEmpleado: true, nombre: true, sede: true, area: true } },
          fotografia: { select: { id: true } },
        },
      }),
    ])

    // fecha y hora se devuelven como cadenas del valor almacenado (hora local de México)
    // para que el cliente las muestre tal cual, sin conversión por zona horaria
    const mapped = data.map((a: any) => ({
      id: a.id,
      tipo: a.tipo,
      fecha: fechaString(a.fecha),
      hora: horaString(a.hora),
      timestamp: a.timestamp,
      numeroEmpleado: a.empleado.numeroEmpleado,
      nombre: a.empleado.nombre,
      sede: a.empleado.sede,
      area: a.empleado.area,
      tieneFotografia: !!a.fotografia,
      fotografiaId: a.fotografia?.id || null,
    }))

    return res.json({ data: mapped, total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) })
  } catch (error) {
    console.error('[GET /api/asistencias] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al consultar asistencias.' })
  }
})

// GET /api/asistencias/exportar — exportar a Excel (protegido, una hoja por día)
app.get('/api/asistencias/exportar', autenticarAdmin, async (req, res) => {
  try {
    const { fecha, desde, hasta, mes, q, sede, area, tipo } = req.query as any

    // Validaciones periodo
    if (desde && hasta) {
      const d = parseLocalDate(desde as string)
      const h = parseLocalDate(hasta as string)
      if (d && h && d > h) {
        return res.status(400).json({ mensaje: 'La fecha "desde" no puede ser posterior a "hasta".' })
      }
      if (d && h) {
        const diff = Math.ceil((h.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)) + 1
        if (diff > 31) return res.status(400).json({ mensaje: 'El periodo no puede ser mayor a 31 días.' })
      }
    }
    if (desde && !hasta) {
      // Solo desde sin hasta: considerar hasta = desde (un día)
    }
    if (!fecha && !desde && !hasta && !mes) {
      // Por defecto mes actual (no todo el histórico)
      const now = new Date()
      const y = now.getFullYear()
      const mo = now.getMonth() + 1
      const mesStr = `${y}-${String(mo).padStart(2, '0')}`
      ;(req.query as any).mes = mesStr
    }

    // Determinar lista de días a exportar
    let dias: Date[] = []
    const whereBase: any = {}
    let nombreArchivo = ''

    // Construir filtro empleado/tipo común
    const empleadoWhere: any = {}
    if (q) {
      const qq = String(q).trim()
      empleadoWhere.OR = [
        { numeroEmpleado: { contains: qq, mode: 'insensitive' } },
        { nombre: { contains: qq, mode: 'insensitive' } },
      ]
    }
    if (sede) empleadoWhere.sede = { contains: String(sede), mode: 'insensitive' }
    if (area) empleadoWhere.area = { contains: String(area), mode: 'insensitive' }
    if (Object.keys(empleadoWhere).length > 0) whereBase.empleado = empleadoWhere
    if (tipo && ['ENTRADA', 'SALIDA_A_COMIDA', 'REGRESO_DE_COMIDA', 'SALIDA'].includes(String(tipo))) {
      whereBase.tipo = String(tipo)
    }

    const headers = ['Número de empleado', 'Nombre completo', 'Sede', 'Área', 'Tipo de asistencia', 'Fecha', 'Hora']

    const formatFecha = (d: Date) => {
      // Usar UTC para evitar desplazamiento por zona horaria (fecha es DATE sin zona)
      const dd = String(d.getUTCDate()).padStart(2, '0')
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
      const yyyy = d.getUTCFullYear()
      return `${dd}/${mm}/${yyyy}`
    }
    const formatHora = (d: Date) => {
      // hora es TIME sin zona: sus componentes UTC son la hora local de México guardada
      return horaString(d)
    }
    const sheetNameFromDate = (d: Date) => {
      const dd = String(d.getUTCDate()).padStart(2, '0')
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
      const yyyy = d.getUTCFullYear()
      return `${dd}-${mm}-${yyyy}`
    }

    // Lógica de días según filtros (prioridad: fecha > desde/hasta > mes > default mes actual)
    const fechaFiltro = fecha as string | undefined
    const desdeFiltro = desde as string | undefined
    const hastaFiltro = hasta as string | undefined
    let mesFiltro = mes as string | undefined
    // Si no hay ningún filtro de fecha pero hay q/sede/area/tipo, usar mes actual como default (ya seteado arriba si era necesario)
    // Re-evaluar si se seteó mes por defecto
    if (!fechaFiltro && !desdeFiltro && !hastaFiltro && !mesFiltro) {
      const hoy = getTodayDate()
      mesFiltro = `${hoy.getUTCFullYear()}-${String(hoy.getUTCMonth() + 1).padStart(2, '0')}`
    }

    if (fechaFiltro) {
      const d = parseLocalDate(fechaFiltro)
      if (!d) return res.status(400).json({ mensaje: 'Fecha no válida. Use YYYY-MM-DD.' })
      dias = [d]
      whereBase.fecha = d
      nombreArchivo = `Asistencias_${sheetNameFromDate(d)}.xlsx`
    } else if (desdeFiltro || hastaFiltro) {
      const d = desdeFiltro ? parseLocalDate(desdeFiltro as string) : null
      const h = hastaFiltro ? parseLocalDate(hastaFiltro as string) : null
      const start = d || h!
      const end = h || d!
      // Validar periodo >31 ya hecho
      dias = []
      // Recorrido con Date.UTC (igual que el resto de fechas del proyecto):
      // los componentes UTC de cada día son su fecha local de México.
      const diasRango = Math.round((end.getTime() - start.getTime()) / 86400000) + 1
      for (let i = 0; i < diasRango; i++) {
        dias.push(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i)))
      }
      whereBase.fecha = { gte: start, lte: end }
      nombreArchivo = `Asistencias_${sheetNameFromDate(start)}_a_${sheetNameFromDate(end)}.xlsx`
    } else if (mesFiltro) {
      const m = String(mesFiltro)
      const [y, mo] = m.split('-').map(Number)
      if (!y || !mo) return res.status(400).json({ mensaje: 'Mes no válido. Use YYYY-MM.' })
      const first = primerDiaMes(y, mo)
      const last = ultimoDiaMes(y, mo)
      const daysInMonth = last.getUTCDate()
      dias = []
      for (let day = 1; day <= daysInMonth; day++) {
        dias.push(new Date(Date.UTC(y, mo - 1, day)))
      }
      whereBase.fecha = { gte: first, lte: last }
      const mesNombres = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']
      nombreArchivo = `Asistencias_${mesNombres[mo-1]}_${y}.xlsx`
    }

    // Consultar todas las asistencias del rango con filtros, ordenadas por numero y hora
    const asistencias = await prisma.asistencia.findMany({
      where: whereBase,
      orderBy: [{ empleado: { numeroEmpleado: 'asc' } }, { hora: 'asc' }],
      select: {
        tipo: true,
        fecha: true,
        hora: true,
        timestamp: true,
        empleado: { select: { numeroEmpleado: true, nombre: true, sede: true, area: true } },
      },
    })

    // Agrupar por fecha string YYYY-MM-DD (usar UTC para evitar desplazamiento)
    const grupos: Record<string, typeof asistencias> = {}
    for (const a of asistencias) {
      const f = a.fecha as Date
      const key = `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}-${String(f.getUTCDate()).padStart(2, '0')}`
      if (!grupos[key]) grupos[key] = []
      grupos[key].push(a)
    }

    const wb = XLSX.utils.book_new()

    for (const dia of dias) {
      const key = `${dia.getUTCFullYear()}-${String(dia.getUTCMonth() + 1).padStart(2, '0')}-${String(dia.getUTCDate()).padStart(2, '0')}`
      const lista = grupos[key] || []
      // Orden ya viene por numero/hora, pero re-ordenar por si acaso
      lista.sort((a: any, b: any) => {
        if (a.empleado.numeroEmpleado !== b.empleado.numeroEmpleado) return a.empleado.numeroEmpleado.localeCompare(b.empleado.numeroEmpleado)
        const ha = a.hora as Date
        const hb = b.hora as Date
        return ha.getTime() - hb.getTime()
      })
      const sheetData: any[][] = [headers]
      for (const a of lista) {
        const f = a.fecha as Date
        const h = a.hora as Date
        sheetData.push([
          a.empleado.numeroEmpleado,
          a.empleado.nombre,
          a.empleado.sede,
          a.empleado.area,
          a.tipo,
          formatFecha(f),
          formatHora(h),
        ])
      }
      const ws = XLSX.utils.aoa_to_sheet(sheetData)
      // Ancho columnas
      ws['!cols'] = [{ wch: 18 }, { wch: 30 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 12 }, { wch: 12 }]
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

// GET /api/asistencias/:id/fotografia — foto de un registro (protegido)
app.get('/api/asistencias/:id/fotografia', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  if (!id) return res.status(400).json({ mensaje: 'Id requerido.' })
  try {
    const foto = await prisma.fotografia.findUnique({ where: { asistenciaId: id } })
    if (!foto) return res.status(404).json({ mensaje: 'Fotografía no encontrada.' })
    return res.json({ data: foto.data, mimeType: foto.mimeType, id: foto.id })
  } catch (error) {
    console.error('[GET /api/asistencias/:id/fotografia] error:', error)
    return res.status(500).json({ mensaje: 'Error interno.' })
  }
})

// PATCH /api/asistencias/:id — corregir tipo (protegido, valida secuencia)
app.patch('/api/asistencias/:id', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  const { tipo } = req.body as { tipo?: string }
  if (!id) return res.status(400).json({ mensaje: 'Id requerido.' })
  if (!tipo) return res.status(400).json({ mensaje: 'Tipo requerido.' })
  const nuevoTipo = String(tipo).trim().toUpperCase()
  if (!SECUENCIA.includes(nuevoTipo as any)) return res.status(400).json({ mensaje: 'Tipo inválido.' })

  try {
    const existente = await prisma.asistencia.findUnique({ where: { id }, select: { id: true, empleadoId: true, fecha: true, tipo: true } })
    if (!existente) return res.status(404).json({ mensaje: 'Asistencia no encontrada.' })

    // Si es el mismo tipo, no hacer nada
    if (existente.tipo === nuevoTipo) return res.json({ mensaje: 'Sin cambios.' })

    // Cargar todas del día para ese empleado
    const delDia = await prisma.asistencia.findMany({
      where: { empleadoId: existente.empleadoId, fecha: existente.fecha },
      orderBy: { timestamp: 'asc' },
      select: { id: true, tipo: true },
    })

    // Simular reemplazo y validar prefijo
    const simulados = delDia.map((a) => (a.id === id ? nuevoTipo : (a.tipo as string)))
    // Verificar duplicado
    if (new Set(simulados).size !== simulados.length) {
      return res.status(400).json({ mensaje: `No se puede corregir: tipo ${nuevoTipo} ya existe ese día.` })
    }
    if (!isValidPrefix(simulados)) {
      return res.status(400).json({ mensaje: 'Corrección inválida: dejaría secuencia incompleta o con hueco. Debe ser prefijo de ENTRADA→SALIDA_A_COMIDA→REGRESO→SALIDA.' })
    }

    const actualizado = await prisma.asistencia.update({
      where: { id },
      data: { tipo: nuevoTipo as any },
      select: { id: true, tipo: true },
    })
    return res.json({ mensaje: 'Asistencia corregida.', asistencia: actualizado })
  } catch (error: any) {
    if (error?.code === 'P2002') return res.status(409).json({ mensaje: 'Ya existe ese tipo ese día.' })
    console.error('[PATCH /api/asistencias/:id] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al corregir.' })
  }
})

// DELETE /api/asistencias/:id — eliminar asistencia (protegido, valida prefijo restante)
app.delete('/api/asistencias/:id', autenticarAdmin, async (req, res) => {
  const id = (req.params.id || '').trim()
  if (!id) return res.status(400).json({ mensaje: 'Id requerido.' })
  try {
    const existente = await prisma.asistencia.findUnique({ where: { id }, select: { id: true, empleadoId: true, fecha: true, tipo: true } })
    if (!existente) return res.status(404).json({ mensaje: 'Asistencia no encontrada.' })

    const delDia = await prisma.asistencia.findMany({
      where: { empleadoId: existente.empleadoId, fecha: existente.fecha },
      orderBy: { timestamp: 'asc' },
      select: { id: true, tipo: true },
    })

    const restantes = delDia.filter((a) => a.id !== id).map((a) => a.tipo as string)
    if (!isValidPrefix(restantes)) {
      return res.status(400).json({ mensaje: 'No se puede eliminar: dejaría secuencia inválida con hueco. Elimine desde el último evento (SALIDA→REGRESO→...).' })
    }

    await prisma.asistencia.delete({ where: { id } })
    // Fotografia se borra por Cascade
    return res.json({ mensaje: 'Asistencia eliminada.' })
  } catch (error) {
    console.error('[DELETE /api/asistencias/:id] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al eliminar.' })
  }
})

// POST /api/admin/login — autenticación administrador
app.post('/api/admin/login', async (req, res) => {
  const { usuario, password } = req.body as { usuario?: string; password?: string }

  if (!usuario?.trim() || !password?.trim()) {
    return res.status(400).json({ mensaje: 'Ingrese usuario y contraseña.' })
  }

  try {
    const admin = await prisma.administrador.findUnique({ where: { usuario: usuario.trim() } })
    if (!admin) {
      return res.status(401).json({ mensaje: 'Usuario o contraseña incorrectos.' })
    }

    const ok = await bcrypt.compare(password, admin.passwordHash)
    if (!ok) {
      return res.status(401).json({ mensaje: 'Usuario o contraseña incorrectos.' })
    }

    const token = jwt.sign({ id: admin.id, usuario: admin.usuario }, JWT_SECRET, { expiresIn: '8h' })

    // No devolver passwordHash
    return res.json({ token, usuario: admin.usuario })
  } catch (error) {
    console.error('[POST /api/admin/login] error:', error)
    return res.status(500).json({ mensaje: 'Error interno al iniciar sesión.' })
  }
})

// Middleware para proteger rutas administrativas futuras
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

// GET /api/admin/me — verifica sesión
app.get('/api/admin/me', autenticarAdmin, (req, res) => {
  return res.json({ admin: (req as any).admin })
})

// POST /api/admin/registro — alta de nuevo administrador con código de autorización
app.post('/api/admin/registro', async (req, res) => {
  const { usuario, email, password, authorizationCode } = req.body as {
    usuario?: string
    email?: string
    password?: string
    authorizationCode?: string
  }

  if (authorizationCode?.trim() !== 'CARGA-AEREA-2026') {
    return res.status(403).json({ mensaje: 'Código Identificador de Autorización inválido. No se permitió el alta.' })
  }

  const u = (usuario || '').trim()
  const p = (password || '').trim()
  if (!u || !p) {
    return res.status(400).json({ mensaje: 'Usuario y contraseña son requeridos.' })
  }

  try {
    const existe = await prisma.administrador.findUnique({ where: { usuario: u } })
    if (existe) {
      return res.status(409).json({ mensaje: 'El usuario ya se encuentra registrado.' })
    }

    const hash = await bcrypt.hash(p, 10)
    const nuevo = await prisma.administrador.create({
      data: {
        usuario: u,
        passwordHash: hash,
        nombre: u,
        rol: 'ADMIN',
      },
      select: { id: true, usuario: true, rol: true },
    })
    return res.status(201).json(nuevo)
  } catch (error) {
    console.error('[POST /api/admin/registro] error:', error)
    return res.status(500).json({ mensaje: 'Error al registrar administrador.' })
  }
})

// PUT /api/admin/password — cambio de contraseña para el administrador autenticado
app.put('/api/admin/password', autenticarAdmin, async (req, res) => {
  const { currentPassword, newPassword } = req.body as {
    currentPassword?: string
    newPassword?: string
  }

  const adminId = (req as any).admin?.id
  if (!adminId) return res.status(401).json({ mensaje: 'No autenticado.' })

  if (!currentPassword?.trim() || !newPassword?.trim()) {
    return res.status(400).json({ mensaje: 'Contraseña actual y nueva son requeridas.' })
  }

  try {
    const admin = await prisma.administrador.findUnique({ where: { id: adminId } })
    if (!admin) return res.status(404).json({ mensaje: 'Administrador no encontrado.' })

    const ok = await bcrypt.compare(currentPassword, admin.passwordHash)
    if (!ok) return res.status(400).json({ mensaje: 'La contraseña actual es incorrecta.' })

    const hash = await bcrypt.hash(newPassword, 10)
    await prisma.administrador.update({
      where: { id: adminId },
      data: { passwordHash: hash },
    })

    return res.json({ mensaje: 'Contraseña actualizada correctamente.' })
  } catch (error) {
    console.error('[PUT /api/admin/password] error:', error)
    return res.status(500).json({ mensaje: 'Error al actualizar contraseña.' })
  }
})

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

const server = app.listen(PORT, () => {
  console.log(`API escuchando en http://localhost:${PORT}`)
})

// Express 5 (express/lib/application.js) registra el callback de app.listen
// tambien como listener de 'error'. Sin este listener, un EADDRINUSE se
// imprimiria como "API escuchando", no habria servidor, el event loop quedaria
// vacio y el proceso saldria con codigo 0 tragandose el fallo.
server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`ERROR: el puerto ${PORT} ya esta en uso. Cierra el proceso que lo ocupa o cambia PORT en server/index.ts.`)
    process.exit(1)
  }
  console.error('ERROR al iniciar el servidor:', e)
  process.exit(1)
})
