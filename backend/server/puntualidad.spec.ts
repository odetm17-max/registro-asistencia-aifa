import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { calcularPuntualidad, type TurnoHorario } from './puntualidad.js'

const hora = (hh: number, mm: number) => new Date(Date.UTC(1970, 0, 1, hh, mm, 0))
const matutino: TurnoHorario = { horaEntrada: hora(9, 0), horaSalida: hora(17, 0), toleranciaMinutos: 10 }

describe('calcularPuntualidad', () => {
  it('ENTRADA antes o en el límite de la tolerancia es A_TIEMPO sin minutos', () => {
    for (const [H, M] of [[8, 45], [9, 0], [9, 10]]) {
      assert.deepEqual(calcularPuntualidad('ENTRADA', matutino, { H, M }), {
        estatus: 'A_TIEMPO',
        minutosRetardo: null,
        minutosSalidaAnticipada: null,
      })
    }
  })

  it('ENTRADA después de la tolerancia cuenta los minutos desde la hora de entrada', () => {
    assert.deepEqual(calcularPuntualidad('ENTRADA', matutino, { H: 9, M: 11 }), {
      estatus: 'RETARDO',
      minutosRetardo: 11,
      minutosSalidaAnticipada: null,
    })
    assert.equal(calcularPuntualidad('ENTRADA', matutino, { H: 10, M: 30 }).minutosRetardo, 90)
  })

  it('sin tolerancia, un minuto tarde ya es RETARDO de 1 min', () => {
    const estricto = { ...matutino, toleranciaMinutos: 0 }
    assert.equal(calcularPuntualidad('ENTRADA', estricto, { H: 9, M: 0 }).estatus, 'A_TIEMPO')
    assert.deepEqual(calcularPuntualidad('ENTRADA', estricto, { H: 9, M: 1 }), {
      estatus: 'RETARDO',
      minutosRetardo: 1,
      minutosSalidaAnticipada: null,
    })
  })

  it('SALIDA desde la hora de salida es A_TIEMPO; antes es SALIDA_ANTICIPADA con minutos', () => {
    assert.equal(calcularPuntualidad('SALIDA', matutino, { H: 17, M: 0 }).estatus, 'A_TIEMPO')
    assert.equal(calcularPuntualidad('SALIDA', matutino, { H: 19, M: 5 }).estatus, 'A_TIEMPO')
    assert.deepEqual(calcularPuntualidad('SALIDA', matutino, { H: 16, M: 45 }), {
      estatus: 'SALIDA_ANTICIPADA',
      minutosRetardo: null,
      minutosSalidaAnticipada: 15,
    })
  })

  it('eventos de comida y empleados sin turno son NO_APLICA', () => {
    const noAplica = { estatus: 'NO_APLICA', minutosRetardo: null, minutosSalidaAnticipada: null }
    assert.deepEqual(calcularPuntualidad('SALIDA_A_COMER', matutino, { H: 15, M: 0 }), noAplica)
    assert.deepEqual(calcularPuntualidad('REGRESO_DE_COMIDA', matutino, { H: 16, M: 30 }), noAplica)
    assert.deepEqual(calcularPuntualidad('ENTRADA', null, { H: 11, M: 0 }), noAplica)
  })
})
