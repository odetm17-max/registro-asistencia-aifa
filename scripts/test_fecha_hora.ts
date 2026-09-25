import 'dotenv/config'
import * as XLSX from 'xlsx'
import { PrismaClient } from '../src/generated/prisma/client.js'
import { TZ_APP, getTodayDate, horaLocalMexico, fechaString, horaString, parseLocalDate } from '../server/fechas.js'

const BASE = 'http://localhost:3001'
const prisma = new PrismaClient()
const NUM = '31000'
type CellValue = string | number | boolean | null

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

// JPEG 1x1 válido (base64 real, no dummy)
const FOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='

function fechaLocalEsperada(instante: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ_APP }).format(instante)
}

function horaLocalEsperada(instante: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ_APP, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(instante)
}

function segundosDe(hhmmss: string): number {
  const [h, m, s] = hhmmss.split(':').map(Number)
  return h * 3600 + m * 60 + s
}

function formatearFechaMostrada(fecha: string): string {
  const m = String(fecha || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return fecha || '—'
  return `${m[3]}/${m[2]}/${m[1]}`
}

async function main() {
  console.log(`=== Zona horaria del sistema: ${TZ_APP} ===`)

  console.log('\n=== A) Conversión determinista cerca de medianoche (regla de negocio) ===')
  // 2026-09-26 23:30:15 hora de México = 2026-09-27T05:30:15Z (el día UTC ya es el 27)
  const casiMedianoche = new Date('2026-09-27T05:30:15.000Z')
  check('getTodayDate no adelanta el día (23:30 local → 26, no 27)', fechaString(getTodayDate(casiMedianoche)) === '2026-09-26', fechaString(getTodayDate(casiMedianoche)))
  check('horaLocalMexico guarda 23:30 y no 05:30', horaString(horaLocalMexico(casiMedianoche)) === '23:30:15', horaString(horaLocalMexico(casiMedianoche)))

  const trasMedianoche = new Date('2026-09-27T06:10:05.000Z')
  check('getTodayDate tras medianoche → 27', fechaString(getTodayDate(trasMedianoche)) === '2026-09-27', fechaString(getTodayDate(trasMedianoche)))
  check('horaLocalMexico tras medianoche → 00:10:05', horaString(horaLocalMexico(trasMedianoche)) === '00:10:05', horaString(horaLocalMexico(trasMedianoche)))

  // Mediodía local: fecha y hora coinciden con el instante
  const mediodia = new Date('2026-09-25T18:00:00.000Z')
  check('mediodía local conserva día y hora', fechaString(getTodayDate(mediodia)) === '2026-09-25' && horaString(horaLocalMexico(mediodia)) === '12:00:00', `${fechaString(getTodayDate(mediodia))} ${horaString(horaLocalMexico(mediodia))}`)

  console.log('\n=== B) parseLocalDate y formateo de valores guardados ===')
  check("parseLocalDate('2026-09-26') → 2026-09-26", fechaString(parseLocalDate('2026-09-26')!) === '2026-09-26')
  check('parseLocalDate rechaza formato inválido', parseLocalDate('26/09/2026') === null)
  check('parseLocalDate rechaza fecha inexistente (2026-02-31)', parseLocalDate('2026-02-31') === null)
  check('fechaString de valor DATE (medianoche UTC)', fechaString(new Date('2026-09-25T00:00:00.000Z')) === '2026-09-25')
  check('horaString de valor TIME (anclado 1970-01-01)', horaString(new Date('1970-01-01T09:28:19.562Z')) === '09:28:19')

  console.log('\n=== C) Prueba real: registrar asistencia y verificar BD + API ===')
  // Limpieza previa del empleado de prueba
  await prisma.asistencia.deleteMany({ where: { empleado: { numeroEmpleado: NUM } } })
  await prisma.empleado.deleteMany({ where: { numeroEmpleado: NUM } })
  const emp = await prisma.empleado.create({
    data: { numeroEmpleado: NUM, nombre: 'Prueba Fecha Hora', sede: 'Sede Prueba', area: 'Area Prueba' },
  })

  const referencia = new Date()
  const res = await fetch(`${BASE}/api/asistencias`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ numeroEmpleado: NUM, fotoBase64: FOTO }),
  })
  const post = await res.json()
  check('POST /api/asistencias 201', res.status === 201, `status=${res.status} ${JSON.stringify(post)}`)

  // 1) Valores realmente guardados en la base de datos
  const filas = await prisma.$queryRawUnsafe<{ fecha: string; hora: string; timestamp: Date }[]>(
    'SELECT fecha::text AS fecha, hora::text AS hora, timestamp FROM "Asistencia" WHERE "empleadoId" = $1',
    emp.id,
  )
  const fila = filas[0]
  const fechaEsperada = fechaLocalEsperada(referencia)
  const horaEsperada = horaLocalEsperada(referencia)
  console.log(`  BD fecha=${fila.fecha} hora=${fila.hora} timestamp=${fila.timestamp.toISOString()}`)
  console.log(`  Esperado (hora local México) fecha=${fechaEsperada} hora=${horaEsperada}`)
  check('BD fecha = fecha local de México', fila.fecha === fechaEsperada, `${fila.fecha} != ${fechaEsperada}`)
  const diffSeg = Math.abs(segundosDe(fila.hora.slice(0, 8)) - segundosDe(horaEsperada))
  check('BD hora = hora local de México (±3s)', diffSeg <= 3, `${fila.hora} vs ${horaEsperada} (diff ${diffSeg}s)`)
  check('BD timestamp = instante real del servidor (±10s)', Math.abs(fila.timestamp.getTime() - referencia.getTime()) <= 10_000, `${fila.timestamp.toISOString()} vs ${referencia.toISOString()}`)
  check('BD hora NO es la hora UTC', fila.hora.slice(0, 8) !== new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(referencia), fila.hora)

  // 2) Lo que devuelve la API
  const login = await fetch(`${BASE}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: 'admin', password: 'admin123' }),
  })
  const token = (await login.json()).token as string
  const auth = { Authorization: `Bearer ${token}` }

  const reporte = await (await fetch(`${BASE}/api/asistencias?fecha=${fechaEsperada}&q=${NUM}`, { headers: auth })).json()
  const filaApi = reporte.data?.[0]
  check('API devuelve el registro con filtro de fecha exacta', !!filaApi, JSON.stringify(reporte).slice(0, 200))
  check('API fecha (cadena YYYY-MM-DD) = BD', filaApi.fecha === fila.fecha, `${filaApi.fecha} != ${fila.fecha}`)
  check('API hora (cadena HH:MM:SS) = BD', filaApi.hora === fila.hora.slice(0, 8), `${filaApi.hora} != ${fila.hora}`)
  check('API fecha no viene como Date UTC (fin de cadena Z)', typeof filaApi.fecha === 'string' && !filaApi.fecha.endsWith('Z'), String(filaApi.fecha))

  // 3) Lo que se muestra en el Reportador
  const mostrada = formatearFechaMostrada(filaApi.fecha)
  const [y, m, d] = fechaEsperada.split('-')
  check('Reportador muestra la fecha correcta (dd/mm/yyyy)', mostrada === `${d}/${m}/${y}`, `${mostrada} != ${d}/${m}/${y}`)
  check('Reportador muestra la hora de la BD tal cual', filaApi.hora === fila.hora.slice(0, 8), `${filaApi.hora}`)

  // Diagnóstico: cómo se habría visto con la conversión anterior (new Date + toLocaleDateString)
  const viejo = new Date(filaApi.fecha + 'T00:00:00.000Z').toLocaleDateString('es-MX', { timeZone: TZ_APP })
  console.log(`  (diagnóstico) Con la lógica anterior la fecha se habría mostrado como: ${viejo} en México`)

  // 4) Filtros: día, mes y periodo deben coincidir con la fecha mostrada
  const mesEsperado = fechaEsperada.slice(0, 7)
  const porMes = await (await fetch(`${BASE}/api/asistencias?mes=${mesEsperado}&q=${NUM}`, { headers: auth })).json()
  check('Filtro por mes incluye el registro', porMes.data?.length === 1, JSON.stringify(porMes.total))
  const ayer = new Date(referencia)
  ayer.setDate(ayer.getDate() - 1)
  const porAyer = await (await fetch(`${BASE}/api/asistencias?fecha=${fechaLocalEsperada(ayer)}&q=${NUM}`, { headers: auth })).json()
  check('Filtro por día anterior NO incluye el registro', porAyer.total === 0, JSON.stringify(porAyer.total))
  const periodo = await (await fetch(`${BASE}/api/asistencias?desde=${fechaEsperada}&hasta=${fechaEsperada}&q=${NUM}`, { headers: auth })).json()
  check('Filtro por periodo (desde=hasta=hoy) incluye el registro', periodo.total === 1, JSON.stringify(periodo.total))

  // 5) Exportación Excel: Fecha y Hora deben coincidir con lo guardado
  const xlsxRes = await fetch(`${BASE}/api/asistencias/exportar?fecha=${fechaEsperada}`, { headers: auth })
  const buf = Buffer.from(await xlsxRes.arrayBuffer())
  const wb = XLSX.read(buf, { type: 'buffer' })
  const hoja = XLSX.utils.sheet_to_json<CellValue[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
  const encabezado = hoja[0] as string[]
  const indiceFecha = encabezado.indexOf('Fecha')
  const indiceHora = encabezado.indexOf('Hora')
  const datos = hoja.slice(1).filter((r) => String(r[0]) === NUM)
  check('Excel: una fila para el empleado', datos.length === 1, JSON.stringify(hoja).slice(0, 300))
  check('Excel: nombre de hoja = fecha del registro (dd-mm-aaaa)', wb.SheetNames[0] === `${d}-${m}-${y}`, `${wb.SheetNames[0]} != ${d}-${m}-${y}`)
  check('Excel: columna Fecha = fecha de la BD', datos[0]?.[indiceFecha] === `${d}/${m}/${y}`, `${datos[0]?.[indiceFecha]}`)
  check('Excel: columna Hora = hora de la BD', datos[0]?.[indiceHora] === fila.hora.slice(0, 8), `${datos[0]?.[indiceHora]} != ${fila.hora.slice(0, 8)}`)

  // Limpieza
  await prisma.asistencia.deleteMany({ where: { empleadoId: emp.id } })
  await prisma.empleado.delete({ where: { id: emp.id } })

  console.log(`\nRESULTADO: ${pass} PASS / ${fail} FAIL`)
  if (fail > 0) process.exitCode = 1
}

main()
  .catch(async (e) => {
    console.error(e)
    await prisma.$disconnect()
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
