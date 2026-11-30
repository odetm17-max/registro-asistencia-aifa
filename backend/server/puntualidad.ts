// server/puntualidad.ts — cálculo de puntualidad contra el turno del empleado.
//
// Función pura (sin Prisma ni reloj del sistema) para poder probarla de forma
// aislada. La comparación se hace a nivel de minuto del reloj de pared de
// México (America/Mexico_City), igual que la versión original de Express:
//   - ENTRADA: A_TIEMPO si llega a más tardar en hora_entrada + tolerancia.
//     Si no, RETARDO con minutos contados DESDE hora_entrada (09:00 + tol 10,
//     llega 09:12 → 12 min de retardo).
//   - SALIDA: A_TIEMPO desde hora_salida; antes, SALIDA_ANTICIPADA con los
//     minutos que faltaban para hora_salida.
//   - SALIDA_A_COMER / REGRESO_DE_COMIDA o sin turno: NO_APLICA.
// Limitación conocida: no se soportan turnos que cruzan medianoche.

export type TipoEvento = 'ENTRADA' | 'SALIDA_A_COMER' | 'REGRESO_DE_COMIDA' | 'SALIDA'
export type EstatusPuntualidad = 'A_TIEMPO' | 'RETARDO' | 'SALIDA_ANTICIPADA' | 'NO_APLICA'

/** Horario del turno. Las horas son valores TIME de Prisma: sus componentes UTC son la hora guardada. */
export interface TurnoHorario {
  horaEntrada: Date
  horaSalida: Date
  toleranciaMinutos: number
}

/** Hora del reloj de pared de México en el instante del marcaje. */
export interface RelojLocal {
  H: number
  M: number
}

export interface ResultadoPuntualidad {
  estatus: EstatusPuntualidad
  minutosRetardo: number | null
  minutosSalidaAnticipada: number | null
}

const NO_APLICA: ResultadoPuntualidad = {
  estatus: 'NO_APLICA',
  minutosRetardo: null,
  minutosSalidaAnticipada: null,
}

function minutosDelDia(hora: Date): number {
  return hora.getUTCHours() * 60 + hora.getUTCMinutes()
}

export function calcularPuntualidad(
  tipo: TipoEvento,
  turno: TurnoHorario | null | undefined,
  reloj: RelojLocal,
): ResultadoPuntualidad {
  if (!turno) return NO_APLICA
  const actual = reloj.H * 60 + reloj.M

  if (tipo === 'ENTRADA') {
    const entrada = minutosDelDia(turno.horaEntrada)
    const tolerancia = Math.max(0, turno.toleranciaMinutos || 0)
    if (actual <= entrada + tolerancia) {
      return { estatus: 'A_TIEMPO', minutosRetardo: null, minutosSalidaAnticipada: null }
    }
    return { estatus: 'RETARDO', minutosRetardo: actual - entrada, minutosSalidaAnticipada: null }
  }

  if (tipo === 'SALIDA') {
    const salida = minutosDelDia(turno.horaSalida)
    if (actual >= salida) {
      return { estatus: 'A_TIEMPO', minutosRetardo: null, minutosSalidaAnticipada: null }
    }
    return {
      estatus: 'SALIDA_ANTICIPADA',
      minutosRetardo: null,
      minutosSalidaAnticipada: salida - actual,
    }
  }

  return NO_APLICA
}
