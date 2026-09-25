import 'dotenv/config'
import * as XLSX from 'xlsx'
import { PrismaClient } from '../src/generated/prisma/client.js'

const BASE = 'http://localhost:3001'
const prisma = new PrismaClient()

let pass = 0
let fail = 0

function check(nombre: string, ok: boolean, detalle = '') {
  if (ok) {
    pass++
    console.log(`PASS  ${nombre}`)
  } else {
    fail++
    console.log(`FAIL  ${nombre} ${detalle}`)
  }
}

async function login(): Promise<string> {
  const res = await fetch(`${BASE}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: 'admin', password: 'admin123' }),
  })
  const json = await res.json()
  if (!json.token) throw new Error(`No se pudo iniciar sesión: ${JSON.stringify(json)}`)
  return json.token as string
}

type Celda = string | number | null

function buildExcel(headers: string[], rows: Celda[][]): Buffer {
  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Empleados')
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

async function importar(token: string, headers: string[], rows: Celda[][]) {
  const buffer = buildExcel(headers, rows)
  const form = new FormData()
  form.append(
    'file',
    new Blob([new Uint8Array(buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    'empleados.xlsx'
  )
  const res = await fetch(`${BASE}/api/empleados/importar`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  return { status: res.status, json: await res.json().catch(() => ({})) }
}

async function empleado(numero: string) {
  return prisma.empleado.findUnique({ where: { numeroEmpleado: numero } })
}

async function run() {
  const token = await login()
  const N1 = '30001'
  const N2 = '30002'
  const N3 = '30003'
  const N4 = '30004'
  const N5 = '30005'

  await prisma.empleado.deleteMany({ where: { numeroEmpleado: { in: [N1, N2, N3, N4, N5] } } })

  const sinEstado = ['Número de empleado', 'Nombre completo', 'Sede', 'Área']

  console.log('=== Caso 1: Excel sin columna Estado con empleados nuevos ===')
  let r = await importar(token, sinEstado, [[N1, 'Nuevo Sin Estado', 'Sede Central', 'Operación']])
  check('importación sin Estado no es rechazada (200)', r.status === 200, `status=${r.status} ${JSON.stringify(r.json)}`)
  check('reporta 1 creado y 0 actualizados', r.json.creados === 1 && r.json.actualizados === 0, JSON.stringify(r.json))
  let e1 = await empleado(N1)
  check('empleado nuevo creado como ACTIVO', e1?.estado === 'ACTIVO', `estado=${e1?.estado}`)

  console.log('\n=== Caso 2: Excel sin Estado actualizando un empleado ACTIVO ===')
  r = await importar(token, sinEstado, [[N1, 'Nuevo Sin Estado Editado', 'Sede Norte', 'Calidad']])
  check('reporta 1 actualizado', r.json.actualizados === 1 && r.json.creados === 0, JSON.stringify(r.json))
  e1 = await empleado(N1)
  check('nombre, sede y área actualizados', e1?.nombre === 'Nuevo Sin Estado Editado' && e1?.sede === 'Sede Norte' && e1?.area === 'Calidad', JSON.stringify(e1))
  check('estado sigue ACTIVO', e1?.estado === 'ACTIVO', `estado=${e1?.estado}`)

  console.log('\n=== Caso 3: Excel sin Estado actualizando un empleado INACTIVO ===')
  await prisma.empleado.update({ where: { numeroEmpleado: N1 }, data: { estado: 'INACTIVO' } })
  r = await importar(token, sinEstado, [[N1, 'Nombre Con Estado Inactivo', 'Sede Sur', 'Logística']])
  check('reporta 1 actualizado', r.json.actualizados === 1, JSON.stringify(r.json))
  e1 = await empleado(N1)
  check('INACTIVO permanece INACTIVO sin columna Estado', e1?.estado === 'INACTIVO', `estado=${e1?.estado}`)
  check('datos actualizados igualmente', e1?.nombre === 'Nombre Con Estado Inactivo' && e1?.sede === 'Sede Sur' && e1?.area === 'Logística', JSON.stringify(e1))

  console.log('\n=== Caso 4: Excel con columna Estado (encabezado "Estado (ACTIVO/INACTIVO)") ===')
  r = await importar(
    token,
    ['Número de empleado', 'Nombre completo', 'Sede', 'Área', 'Estado (ACTIVO/INACTIVO)'],
    [[N2, 'Nuevo Con Estado', 'Sede Este', 'Mantenimiento', 'INACTIVO']]
  )
  check('acepta encabezado Estado (ACTIVO/INACTIVO)', r.status === 200 && r.json.creados === 1, `status=${r.status} ${JSON.stringify(r.json)}`)
  let e2 = await empleado(N2)
  check('nuevo creado INACTIVO por columna Estado', e2?.estado === 'INACTIVO', `estado=${e2?.estado}`)

  console.log('\n=== Caso 5: Excel con columna Estado y celda vacía ===')
  r = await importar(
    token,
    ['Número de empleado', 'Nombre completo', 'Sede', 'Área', 'Estado'],
    [
      [N3, 'Nuevo Estado Vacio', 'Sede Oeste', 'Ventas', ''],
      [N2, 'Nuevo Con Estado Editado', 'Sede Este', 'Mantenimiento', ''],
    ]
  )
  check('celda vacía no genera error', r.status === 200 && r.json.erroresCount === 0, `status=${r.status} ${JSON.stringify(r.json)}`)
  const e3 = await empleado(N3)
  check('nuevo con Estado vacío creado como ACTIVO', e3?.estado === 'ACTIVO', `estado=${e3?.estado}`)
  e2 = await empleado(N2)
  check('existente con Estado vacío conserva INACTIVO', e2?.estado === 'INACTIVO', `estado=${e2?.estado}`)
  check('existente con Estado vacío actualiza nombre/sede/área', e2?.nombre === 'Nuevo Con Estado Editado' && e2?.sede === 'Sede Este', JSON.stringify(e2))

  console.log('\n=== Caso 6: Estado ACTIVO/INACTIVO en existentes ===')
  r = await importar(
    token,
    ['Número de empleado', 'Nombre completo', 'Sede', 'Área', 'Estado'],
    [
      [N1, 'Reactivado Por Excel', 'Sede Central', 'Operación', 'ACTIVO'],
      [N3, 'Desactivado Por Excel', 'Sede Oeste', 'Ventas', 'INACTIVO'],
    ]
  )
  check('actualiza estados explícitos', r.status === 200 && r.json.actualizados === 2 && r.json.erroresCount === 0, `status=${r.status} ${JSON.stringify(r.json)}`)
  e1 = await empleado(N1)
  const e3b = await empleado(N3)
  check('existente INACTIVO pasa a ACTIVO con celda ACTIVO', e1?.estado === 'ACTIVO', `estado=${e1?.estado}`)
  check('existente ACTIVO pasa a INACTIVO con celda INACTIVO', e3b?.estado === 'INACTIVO', `estado=${e3b?.estado}`)

  console.log('\n=== Caso 7: Deshacer importación sin Estado ===')
  r = await importar(token, sinEstado, [[N5, 'Temporal Para Deshacer', 'Sede Temporal', 'Area Temporal']])
  check('importación sin Estado crea snapshot', r.status === 200 && !!r.json.importacionId, JSON.stringify(r.json))
  const antes = await empleado(N5)
  check('empleado creado antes de deshacer', !!antes, 'no encontrado')
  const deshacer = await fetch(`${BASE}/api/empleados/importar/deshacer`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  const dj = await deshacer.json().catch(() => ({}))
  check('deshacer responde 200', deshacer.status === 200, `status=${deshacer.status} ${JSON.stringify(dj)}`)
  const despues = await empleado(N5)
  check('empleado eliminado al deshacer creación sin Estado', despues === null, JSON.stringify(despues))

  console.log('\n=== Validación: Estado inválido sigue reportándose ===')
  r = await importar(token, ['Número de empleado', 'Nombre completo', 'Sede', 'Área', 'Estado'], [[N4, 'Estado Invalido', 'Sede', 'Area', 'PENDIENTE']])
  check('Estado inválido genera error por fila', r.status === 200 && r.json.erroresCount === 1 && /Estado inválido/.test(r.json.errores[0]?.motivo || ''), JSON.stringify(r.json))

  console.log('\n=== Validación: siguen siendo obligatorias las 4 columnas base ===')
  r = await importar(token, ['Número de empleado', 'Nombre completo', 'Sede'], [[N4, 'Falta Area', 'Sede', '']])
  check('falta Área → 400', r.status === 400 && /Área/.test(r.json.mensaje || ''), `status=${r.status} ${JSON.stringify(r.json)}`)

  console.log('\n=== Validación: normalización de encabezados (mayúsculas, acentos, espacios) ===')
  r = await importar(token, ['  NÚMERO DE EMPLEADO ', ' nombre completo ', ' SEDE ', 'ÁREA'], [[N4, 'Normalizado', 'Sede Norm', 'Area Norm']])
  check('encabezados tolerantes aceptados', r.status === 200 && r.json.creados === 1 && r.json.erroresCount === 0, `status=${r.status} ${JSON.stringify(r.json)}`)
  const e4 = await empleado(N4)
  check('empleado normalizado creado ACTIVO', e4?.nombre === 'Normalizado' && e4?.estado === 'ACTIVO', JSON.stringify(e4))

  await prisma.empleado.deleteMany({ where: { numeroEmpleado: { in: [N1, N2, N3, N4, N5] } } })
  await prisma.$disconnect()

  console.log(`\nRESULTADO: ${pass} PASS / ${fail} FAIL`)
  if (fail > 0) process.exitCode = 1
}

run().catch(async (e) => {
  console.error(e)
  await prisma.$disconnect().catch(() => undefined)
  process.exitCode = 1
})
