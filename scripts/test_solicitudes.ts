// Prueba específica: solicitudes de activación de empleados INACTIVOS
// INACTIVO -> Solicitar -> PENDIENTE -> admin activa -> ACTIVO -> ATENDIDA
// Además: no se pueden duplicar solicitudes PENDIENTE, y seguridad.
import 'dotenv/config'
import { PrismaClient } from '../src/generated/prisma/client.js'

type Solicitud = {
  id: string
  estado: string
  fechaSolicitud: string
  fechaAtencion: string | null
  numeroEmpleado: string
  nombre: string
  sede: string
  area: string
}

type Respuesta = {
  solicitud: Solicitud
  empleado: { numeroEmpleado: string; estado: string }
}

const prisma = new PrismaClient()
const BASE = 'http://localhost:3001'
const NUM = '88888'

let pass = 0
let fail = 0

function check(nombre: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${nombre}${extra ? ' | ' + extra : ''}`)
  if (ok) pass++
  else fail++
}

async function api(method: string, path: string, body?: unknown, token?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  let json: Record<string, unknown>
  try {
    json = await res.json()
  } catch {
    json = {}
  }
  return { status: res.status, json }
}

async function main() {
  // Limpieza previa
  await prisma.solicitudActivacion.deleteMany({ where: { empleado: { numeroEmpleado: NUM } } })
  await prisma.asistencia.deleteMany({ where: { empleado: { numeroEmpleado: NUM } } })
  await prisma.empleado.deleteMany({ where: { numeroEmpleado: NUM } })

  const login = await api('POST', '/api/admin/login', { usuario: 'admin', password: 'admin123' })
  const token = login.json.token as string | undefined
  if (!token) throw new Error(`login falló: HTTP ${login.status} ${JSON.stringify(login.json)}`)

  // Empleado INACTIVO
  await api('POST', '/api/empleados', { numeroEmpleado: NUM, nombre: 'Empleado Solicitud', sede: 'Sede Test', area: 'Area Test', estado: 'INACTIVO' }, token)

  // 0) El empleado INACTIVO no puede registrar asistencia
  const foto = 'data:image/jpeg;base64,' + 'A'.repeat(200) // cadena falsa: solo cumple la validación de longitud y prefijo data:image/
  const bloq = await api('POST', '/api/asistencias', { numeroEmpleado: NUM, fotoBase64: foto })
  check('INACTIVO no puede registrar asistencia', bloq.status === 403 && bloq.json.mensaje === 'El empleado se encuentra inactivo y no puede registrar asistencia.', `HTTP ${bloq.status}`)

  // 1) El empleado crea la solicitud (flujo público, sin token)
  const sol = await api('POST', '/api/solicitudes-activacion', { numeroEmpleado: NUM })
  check('Empleado crea solicitud sin autenticación (público)', sol.status === 201, `HTTP ${sol.status}`)
  check('Solicitud creada en estado PENDIENTE', sol.json.estado === 'PENDIENTE', `estado=${sol.json.estado}`)
  check('Solicitud tiene fechaSolicitud y fechaAtencion nula', !!sol.json.fechaSolicitud && sol.json.fechaAtencion === null)
  let solId = sol.json.id as string

  // 2) No se puede duplicar mientras exista PENDIENTE
  const dup = await api('POST', '/api/solicitudes-activacion', { numeroEmpleado: NUM })
  check('No se duplica solicitud PENDIENTE', dup.status === 409 && dup.json.mensaje === 'Ya existe una solicitud de activación pendiente para este empleado.', `HTTP ${dup.status} "${dup.json.mensaje}"`)
  const totalPendientes = await prisma.solicitudActivacion.count({ where: { empleado: { numeroEmpleado: NUM }, estado: 'PENDIENTE' } })
  check('Solo existe 1 solicitud PENDIENTE en BD', totalPendientes === 1, `count=${totalPendientes}`)

  // 2b) Carrera: N peticiones simultaneas. Solo una puede crear la solicitud;
  // el indice unico parcial "SolicitudActivacion_pendiente_unico" bloquea a las demas.
  await prisma.solicitudActivacion.deleteMany({ where: { empleado: { numeroEmpleado: NUM } } })
  const N = 8
  const simultaneas = await Promise.all(
    Array.from({ length: N }, () => api('POST', '/api/solicitudes-activacion', { numeroEmpleado: NUM })),
  )
  const creados = simultaneas.filter((r) => r.status === 201)
  const conflictos = simultaneas.filter(
    (r) => r.status === 409 && r.json.mensaje === 'Ya existe una solicitud de activación pendiente para este empleado.',
  )
  const otros = simultaneas.filter((r) => r.status !== 201 && r.status !== 409)
  check(`${N} solicitudes simultaneas: exactamente 1 creada (201)`, creados.length === 1,
    `201=${creados.length} 409=${conflictos.length} otros=${otros.map((r) => r.status).join('/') || 'ninguno'}`)
  check(`${N} solicitudes simultaneas: las otras devuelven 409 con el mensaje definido`, conflictos.length === N - 1,
    `409=${conflictos.length}`)
  const pendientesCarrera = await prisma.solicitudActivacion.count({
    where: { empleado: { numeroEmpleado: NUM }, estado: 'PENDIENTE' },
  })
  check('BD: solo 1 PENDIENTE tras la carrera (indice unico parcial)', pendientesCarrera === 1, `count=${pendientesCarrera}`)

  // La carrera dejo una sola solicitud valida: se reutiliza para el resto del flujo.
  const pendienteCarrera = await prisma.solicitudActivacion.findFirst({
    where: { empleado: { numeroEmpleado: NUM }, estado: 'PENDIENTE' },
    select: { id: true },
  })
  solId = pendienteCarrera!.id

  // 3) El empleado NO puede cambiar su propio estado
  const auto = await api('PATCH', `/api/empleados/${NUM}/estado`, { estado: 'ACTIVO' })
  check('Empleado no puede activar su propio estado (401/403)', auto.status === 401 || auto.status === 403, `HTTP ${auto.status}`)
  const estadoTrasIntento = (await prisma.empleado.findUnique({ where: { numeroEmpleado: NUM } }))!.estado
  check('Empleado sigue INACTIVO tras intento no autorizado', estadoTrasIntento === 'INACTIVO', `estado=${estadoTrasIntento}`)

  // 4) Consultar solicitudes requiere admin
  const sinToken = await api('GET', '/api/solicitudes-activacion')
  check('Listar solicitudes sin token -> 401', sinToken.status === 401, `HTTP ${sinToken.status}`)

  // 5) El admin ve la solicitud pendiente con los datos pedidos
  const list = await api('GET', '/api/solicitudes-activacion', undefined, token)
  check('Admin lista solicitudes pendientes', list.status === 200 && Array.isArray(list.json), `HTTP ${list.status}`)
  const pendientes = list.json as unknown as Solicitud[]
  const pendiente = pendientes.find((s) => s.id === solId)
  check('La solicitud aparece en la lista del admin', !!pendiente)
  check('La solicitud incluye fecha, número, nombre, sede, área y estado',
    !!pendiente?.fechaSolicitud && pendiente?.numeroEmpleado === NUM && pendiente?.nombre === 'Empleado Solicitud' &&
    pendiente?.sede === 'Sede Test' && pendiente?.area === 'Area Test' && pendiente?.estado === 'PENDIENTE',
    JSON.stringify(pendiente && { f: !!pendiente.fechaSolicitud, n: pendiente.numeroEmpleado, nom: pendiente.nombre, s: pendiente.sede, a: pendiente.area, e: pendiente.estado }))

  // 6) Activar requiere admin
  const actSinToken = await api('PATCH', `/api/solicitudes-activacion/${solId}/activar`)
  check('Activar solicitud sin token -> 401', actSinToken.status === 401, `HTTP ${actSinToken.status}`)

  // 7) El admin activa: empleado ACTIVO y solicitud ATENDIDA con fechaAtencion
  const act = await api('PATCH', `/api/solicitudes-activacion/${solId}/activar`, undefined, token)
  check('Admin activa la solicitud', act.status === 200, `HTTP ${act.status} ${JSON.stringify(act.json).slice(0, 120)}`)
  const activated = act.json as unknown as Respuesta
  check('Empleado quedó ACTIVO', activated.empleado?.estado === 'ACTIVO', `estado=${activated.empleado?.estado}`)
  check('Solicitud quedó ATENDIDA', activated.solicitud?.estado === 'ATENDIDA', `estado=${activated.solicitud?.estado}`)
  check('Solicitud registró fechaAtencion', !!activated.solicitud?.fechaAtencion)

  const fila = await prisma.solicitudActivacion.findUnique({ where: { id: solId } })
  check('BD: solicitud ATENDIDA con fechaAtencion', fila!.estado === 'ATENDIDA' && fila!.fechaAtencion !== null, `estado=${fila!.estado} fechaAtencion=${fila!.fechaAtencion}`)
  const emp = await prisma.empleado.findUnique({ where: { numeroEmpleado: NUM } })
  check('BD: empleado ACTIVO', emp!.estado === 'ACTIVO', `estado=${emp!.estado}`)

  // 8) Ya no aparece entre las pendientes
  const list2 = await api('GET', '/api/solicitudes-activacion', undefined, token)
  check('La solicitud atendida ya no está en pendientes', !(list2.json as unknown as Solicitud[]).some((s) => s.id === solId))
  check('No quedan pendientes para ese empleado',
    (await prisma.solicitudActivacion.count({ where: { empleado: { numeroEmpleado: NUM }, estado: 'PENDIENTE' } })) === 0)

  // 9) Nueva solicitud tras activar: empleado ya ACTIVO no debe poder solicitarla
  const solActivo = await api('POST', '/api/solicitudes-activacion', { numeroEmpleado: NUM })
  check('Empleado ya ACTIVO no genera solicitud', solActivo.status === 409, `HTTP ${solActivo.status} "${solActivo.json.mensaje}"`)

  // 10) Cerrar solicitud: RECHAZADA y el empleado NO cambia
  await prisma.empleado.update({ where: { numeroEmpleado: NUM }, data: { estado: 'INACTIVO' } })
  const sol2 = await api('POST', '/api/solicitudes-activacion', { numeroEmpleado: NUM })
  check('Se crea nueva solicitud tras volver a INACTIVO', sol2.status === 201, `HTTP ${sol2.status}`)
  const sol2Id = sol2.json.id as string
  const cerrar = await api('PATCH', `/api/solicitudes-activacion/${sol2Id}/cerrar`, undefined, token)
  check('Admin cierra la solicitud', cerrar.status === 200 && cerrar.json.estado === 'RECHAZADA', `HTTP ${cerrar.status} estado=${cerrar.json.estado}`)
  const emp2 = await prisma.empleado.findUnique({ where: { numeroEmpleado: NUM } })
  check('Cerrar NO cambia el estado del empleado', emp2!.estado === 'INACTIVO', `estado=${emp2!.estado}`)
  const s2 = await prisma.solicitudActivacion.findUnique({ where: { id: sol2Id } })
  check('BD: solicitud RECHAZADA con fechaAtencion', s2!.estado === 'RECHAZADA' && s2!.fechaAtencion !== null)
  const list3 = await api('GET', '/api/solicitudes-activacion', undefined, token)
  check('La solicitud cerrada no aparece en pendientes', !(list3.json as unknown as Solicitud[]).some((s) => s.id === sol2Id))
  const cerrarSinToken = await api('PATCH', `/api/solicitudes-activacion/${sol2Id}/cerrar`)
  check('Cerrar solicitud sin token -> 401', cerrarSinToken.status === 401, `HTTP ${cerrarSinToken.status}`)

  // 11) No se puede resolver dos veces
  const dbl = await api('PATCH', `/api/solicitudes-activacion/${sol2Id}/activar`, undefined, token)
  check('No se puede activar una solicitud ya cerrada', dbl.status === 409, `HTTP ${dbl.status}`)

  // 12) Número inexistente
  const noExiste = await api('POST', '/api/solicitudes-activacion', { numeroEmpleado: '000000' })
  check('Número inexistente -> 404', noExiste.status === 404, `HTTP ${noExiste.status}`)

  // Comprobar que no se alteraron los datos del Reportador
  const otras = await prisma.asistencia.findMany({
    where: { empleado: { numeroEmpleado: { not: NUM } } },
    orderBy: [{ fecha: 'asc' }, { hora: 'asc' }],
    select: { fecha: true, hora: true, tipo: true, empleado: { select: { numeroEmpleado: true } } },
  })
  check('Datos existentes intactos (conteo sin cambios)', otras.length === 5,
    `count=${otras.length} [${otras.map((a) => a.empleado.numeroEmpleado + ':' + a.tipo).join(', ')}]`)

  // Limpieza
  await prisma.solicitudActivacion.deleteMany({ where: { empleado: { numeroEmpleado: NUM } } })
  await prisma.asistencia.deleteMany({ where: { empleado: { numeroEmpleado: NUM } } })
  await prisma.empleado.deleteMany({ where: { numeroEmpleado: NUM } })

  console.log(`\nRESULTADO: ${pass} PASS / ${fail} FAIL`)
  if (fail > 0) process.exitCode = 1
}
main()
