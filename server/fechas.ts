// server/fechas.ts — manejo de fecha/hora en el horario local de México (America/Mexico_City)
//
// Prisma serializa los campos Date de JS hacia columnas PostgreSQL DATE/TIME
// (sin zona horaria) usando los componentes UTC del instante, no los locales.
// Por eso, para guardar y para filtrar se construyen Dates con Date.UTC a partir
// de las partes del reloj de pared de México: así el valor almacenado en
// `fecha` (DATE) y `hora` (TIME) es exactamente la hora local de México, y los
// filtros del Reportador usan el mismo día que se guardó.

export const TZ_APP = 'America/Mexico_City'

type Partes = {
  y: number
  m: number
  d: number
  H: number
  M: number
  S: number
  ms: number
}

const partesFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ_APP,
  hour12: false,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

// Partes del reloj de pared de México de un instante dado.
export function partesLocales(instante: Date): Partes {
  const p: Record<string, number> = {}
  for (const { type, value } of partesFmt.formatToParts(instante)) {
    if (type !== 'literal') p[type] = Number(value)
  }
  const H = p.hour === 24 ? 0 : p.hour
  return { y: p.year, m: p.month, d: p.day, H, M: p.minute, S: p.second, ms: instante.getMilliseconds() }
}

// Día local de México, listo para columna @db.Date y para filtros.
export function getTodayDate(instante: Date = new Date()): Date {
  const { y, m, d } = partesLocales(instante)
  return new Date(Date.UTC(y, m - 1, d))
}

// 'YYYY-MM-DD' de un instante para Colombia/parseo de filtros.
export function parseLocalDate(str: string): Date | null {
  const m = String(str).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return null
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (isNaN(date.getTime())) return null
  // Rechaza fechas inexistentes como 2026-02-31 (Date.UTCNormaliza al mes siguiente)
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null
  return date
}

// Hora local de México lista para columna @db.Time (TIME sin zona).
export function horaLocalMexico(instante: Date): Date {
  const { H, M, S, ms } = partesLocales(instante)
  return new Date(Date.UTC(1970, 0, 1, H, M, S, ms))
}

// 'YYYY-MM-DD' a partir de un valor DATE (sus componentes UTC son el día guardado).
export function fechaString(d: Date): string {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

// 'HH:MM:SS' a partir de un valor TIME (sus componentes UTC son la hora guardada).
export function horaString(d: Date): string {
  const H = String(d.getUTCHours()).padStart(2, '0')
  const M = String(d.getUTCMinutes()).padStart(2, '0')
  const S = String(d.getUTCSeconds()).padStart(2, '0')
  return `${H}:${M}:${S}`
}

// Primer y último día (inclusive) de un mes 'YYYY-MM' en México.
export function primerDiaMes(y: number, mo: number): Date {
  return new Date(Date.UTC(y, mo - 1, 1))
}

export function ultimoDiaMes(y: number, mo: number): Date {
  return new Date(Date.UTC(y, mo, 0))
}
