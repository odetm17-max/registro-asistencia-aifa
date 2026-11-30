import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  MENSAJE_MOTIVO,
  MENSAJE_NOMBRE,
  MENSAJE_EMAIL_ADMIN,
  MENSAJE_NUMERO_EMPLEADO,
  clasificarIdentificadorLogin,
  generarPasswordTemporal,
  validarEmailAdmin,
  passwordSegura,
  transicionEstado,
  validarEmail,
  validarMotivo,
  validarNombreCompleto,
  validarNumeroEmpleado,
} from './validaciones.js'

describe('validarNumeroEmpleado', () => {
  it('acepta solo dígitos y conserva los ceros iniciales', () => {
    assert.deepEqual(validarNumeroEmpleado(' 00123 '), { ok: true, valor: '00123' })
    assert.deepEqual(validarNumeroEmpleado('9'.repeat(50)), { ok: true, valor: '9'.repeat(50) })
  })

  it('rechaza letras, guiones, decimales, vacíos y más de 50 dígitos', () => {
    for (const valor of ['EMP-01', '12.5', '12 34', '', '   ', '1'.repeat(51)]) {
      const r = validarNumeroEmpleado(valor)
      assert.equal(r.ok, false, `debería rechazar "${valor}"`)
    }
    assert.deepEqual(validarNumeroEmpleado('A1'), { ok: false, mensaje: MENSAJE_NUMERO_EMPLEADO })
    assert.equal(validarNumeroEmpleado(undefined).ok, false)
  })
})

describe('validarNombreCompleto', () => {
  it('acepta acentos, ñ, apóstrofes, guiones y puntos (igual que FastAPI)', () => {
    for (const nombre of ['María José Núñez', "O'Connor", 'Ana-Lucía Pérez', 'Ma. Fernanda López', 'D’Angelo']) {
      assert.deepEqual(validarNombreCompleto(` ${nombre} `), { ok: true, valor: nombre })
    }
  })

  it('rechaza dígitos, símbolos, solo puntuación, caracteres de control y más de 200', () => {
    for (const nombre of ['Juan 2', 'Ana@Pérez', '...', '-', 'Juan\tPérez\u0007', 'a'.repeat(201)]) {
      assert.equal(validarNombreCompleto(nombre).ok, false, `debería rechazar "${nombre}"`)
    }
    assert.deepEqual(validarNombreCompleto('Juan_Pérez'), { ok: false, mensaje: MENSAJE_NOMBRE })
    assert.equal(validarNombreCompleto('').ok, false)
  })
})

describe('validarMotivo', () => {
  it('acepta de 5 a 255 caracteres y normaliza espacios', () => {
    assert.deepEqual(validarMotivo('  Marcaje   duplicado\npor error '), {
      ok: true,
      valor: 'Marcaje duplicado por error',
    })
    assert.equal(validarMotivo('x'.repeat(255)).ok, true)
  })

  it('rechaza motivos cortos, largos, vacíos o que no son texto', () => {
    for (const motivo of ['', 'abc', '    a   ', 'x'.repeat(256), undefined, null, 42]) {
      assert.deepEqual(validarMotivo(motivo), { ok: false, mensaje: MENSAJE_MOTIVO })
    }
  })
})

describe('transicionEstado', () => {
  const ahora = new Date('2026-11-30T18:00:00.000Z')

  it('reactivar limpia la fecha y el motivo de baja', () => {
    assert.deepEqual(transicionEstado('INACTIVO', 'ACTIVO', undefined, ahora), {
      ok: true,
      datos: { fechaBaja: null, motivoBaja: null },
    })
  })

  it('dar de baja exige motivo y registra la fecha (también en altas inactivas)', () => {
    assert.deepEqual(transicionEstado('ACTIVO', 'INACTIVO', 'Renuncia voluntaria', ahora), {
      ok: true,
      datos: { fechaBaja: ahora, motivoBaja: 'Renuncia voluntaria' },
    })
    assert.equal(transicionEstado('ACTIVO', 'INACTIVO', undefined, ahora).ok, false)
    assert.equal(transicionEstado(null, 'INACTIVO', 'abc', ahora).ok, false)
    assert.equal(transicionEstado(null, 'INACTIVO', 'Alta pendiente de contrato', ahora).ok, true)
  })

  it('un empleado ya inactivo conserva su fecha y solo actualiza el motivo si se envía', () => {
    assert.deepEqual(transicionEstado('INACTIVO', 'INACTIVO', undefined, ahora), { ok: true, datos: {} })
    assert.deepEqual(transicionEstado('INACTIVO', 'INACTIVO', 'Baja definitiva por RH', ahora), {
      ok: true,
      datos: { motivoBaja: 'Baja definitiva por RH' },
    })
    assert.equal(transicionEstado('INACTIVO', 'INACTIVO', 'no', ahora).ok, false)
  })
})

describe('cuentas de administrador', () => {
  it('passwordSegura aplica la misma regla que el frontend', () => {
    assert.equal(passwordSegura('Admin123!'), true)
    // La barra invertida también cuenta como carácter especial (igual que el frontend)
    assert.equal(passwordSegura('Admin123\\'), true)
    for (const p of ['admin123!', 'ADMIN123!', 'Admin!!!!', 'Admin1234', 'Ad1!']) {
      assert.equal(passwordSegura(p), false, `debería rechazar "${p}"`)
    }
  })

  it('validarEmail normaliza a minúsculas y rechaza formatos inválidos', () => {
    assert.deepEqual(validarEmail('  Admin@AIFA.gob.MX '), { ok: true, valor: 'admin@aifa.gob.mx' })
    for (const e of ['', 'admin', 'admin@', 'admin@aifa', 'a b@aifa.mx', `${'a'.repeat(150)}@x.mx`, 42]) {
      assert.equal(validarEmail(e).ok, false, `debería rechazar "${e}"`)
    }
  })

  it('generarPasswordTemporal siempre cumple la política y no se repite', () => {
    const generadas = new Set<string>()
    for (let i = 0; i < 500; i++) {
      const p = generarPasswordTemporal()
      assert.equal(p.length, 12)
      assert.equal(passwordSegura(p), true, `no cumple la política: ${p}`)
      assert.doesNotMatch(p, /[0O1lI]/)
      generadas.add(p)
    }
    assert.equal(generadas.size, 500)
    assert.equal(generarPasswordTemporal(4).length, 8)
  })
})

describe('correo corporativo de administrador', () => {
  it('acepta solo @carga-aerea.com, sin distinguir mayúsculas y quitando espacios externos', () => {
    assert.deepEqual(validarEmailAdmin('  Jonathan.Rodriguez@Carga-Aerea.COM '), {
      ok: true,
      valor: 'jonathan.rodriguez@carga-aerea.com',
    })
  })

  it('rechaza otros dominios, subdominios y dominios parecidos', () => {
    for (const email of [
      'jonathan@gmail.com',
      'admin@mail.carga-aerea.com',
      'admin@carga-aerea.com.mx',
      'admin@cargaaerea.com',
      'admin@evil-carga-aerea.com',
      'admin@carga-aerea.com@gmail.com',
    ]) {
      assert.equal(validarEmailAdmin(email).ok, false, `debería rechazar "${email}"`)
    }
    assert.deepEqual(validarEmailAdmin('admin@gmail.com'), { ok: false, mensaje: MENSAJE_EMAIL_ADMIN })
    assert.equal(validarEmailAdmin('ad min@carga-aerea.com').ok, false)
  })

  it('clasifica el identificador de login como usuario o correo corporativo', () => {
    assert.deepEqual(clasificarIdentificadorLogin(' admin '), { tipo: 'username', valor: 'admin' })
    assert.deepEqual(clasificarIdentificadorLogin('Admin@Carga-Aerea.com'), {
      tipo: 'email',
      valor: 'admin@carga-aerea.com',
    })
    assert.equal(clasificarIdentificadorLogin('jonathan@gmail.com'), null)
    assert.equal(clasificarIdentificadorLogin('   '), null)
    assert.equal(clasificarIdentificadorLogin(undefined), null)
  })
})
