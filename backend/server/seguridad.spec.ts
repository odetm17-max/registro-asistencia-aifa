import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'
import {
  ContadorCapturas,
  MAX_CAPTURAS_POR_TOKEN,
  emitirTokenEnrolamiento,
  esPayloadDeSesionAdmin,
  verificarTokenEnrolamiento,
} from './tokensEnrolamiento.js'
import { ErrorServicioFacial, reconocerRostro, registrarFotoBiometrica } from './servicioFacial.js'
import { codigoCoincide } from './validaciones.js'

const SECRETO = 'secreto-de-prueba-suficientemente-largo'

describe('tokens de enrolamiento facial', () => {
  it('liga el token a un empleado y a un admin, con expiración corta', () => {
    const { token, expiraEn } = emitirTokenEnrolamiento(SECRETO, { numeroEmpleado: '00123', adminId: 'a1' })
    const datos = verificarTokenEnrolamiento(SECRETO, token)
    assert.equal(datos?.numeroEmpleado, '00123')
    assert.equal(datos?.adminId, 'a1')
    assert.ok(expiraEn - Date.now() <= 10 * 60 * 1000 && expiraEn > Date.now())
  })

  it('rechaza tokens de admin, expirados, con otra firma o manipulados', () => {
    const admin = jwt.sign({ id: 'a1', usuario: 'admin', rol: 'SUPERADMIN' }, SECRETO, { expiresIn: '8h' })
    assert.equal(verificarTokenEnrolamiento(SECRETO, admin), null)
    const { token } = emitirTokenEnrolamiento(SECRETO, { numeroEmpleado: '1', adminId: 'a1' }, -10)
    assert.equal(verificarTokenEnrolamiento(SECRETO, token), null)
    const otro = emitirTokenEnrolamiento('otro-secreto-distinto-y-largo', { numeroEmpleado: '1', adminId: 'a1' })
    assert.equal(verificarTokenEnrolamiento(SECRETO, otro.token), null)
    assert.equal(verificarTokenEnrolamiento(SECRETO, 'no.es.jwt'), null)
  })

  it('un token de enrolamiento nunca vale como sesión de administrador', () => {
    const { token } = emitirTokenEnrolamiento(SECRETO, { numeroEmpleado: '1', adminId: 'a1' })
    assert.equal(esPayloadDeSesionAdmin(jwt.verify(token, SECRETO, { audience: 'kiosco-enrolamiento' })), false)
    assert.equal(esPayloadDeSesionAdmin({ id: 'a1', usuario: 'admin' }), true)
    assert.equal(esPayloadDeSesionAdmin({ usuario: 'admin' }), false)
  })

  it('limita las capturas exitosas por token', () => {
    const contador = new ContadorCapturas()
    const expira = Date.now() + 60_000
    for (let i = 0; i < MAX_CAPTURAS_POR_TOKEN; i++) {
      assert.ok(contador.disponibles('j1') > 0)
      contador.registrar('j1', expira)
    }
    assert.equal(contador.disponibles('j1'), 0)
    assert.equal(contador.disponibles('j2'), MAX_CAPTURAS_POR_TOKEN)
  })
})

describe('código de registro de administradores', () => {
  it('compara en tiempo constante y exige código configurado', () => {
    assert.equal(codigoCoincide('Codigo-Largo-2026', 'Codigo-Largo-2026'), true)
    assert.equal(codigoCoincide('codigo-largo-2026', 'Codigo-Largo-2026'), false)
    assert.equal(codigoCoincide('Codigo', 'Codigo-Largo-2026'), false)
    assert.equal(codigoCoincide('', ''), false)
    assert.equal(codigoCoincide(undefined, 'Codigo-Largo-2026'), false)
  })
})

describe('cliente del servicio facial', () => {
  const config = { baseUrl: 'http://facial:8000/', apiKey: 'clave-interna' }
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9])

  it('envía la clave interna y la foto a /reconocer-rostro', async () => {
    let visto: { url: string; init?: RequestInit } | null = null
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      visto = { url, init }
      return new Response(
        JSON.stringify({ matched: true, numero_empleado: '00123', nombre: 'Ana', estado: 'ACTIVO', distancia: 0.2, umbral: 0.68 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }) as unknown as typeof fetch

    const r = await reconocerRostro(config, jpeg, fakeFetch)
    assert.equal(r.numero_empleado, '00123')
    assert.equal(visto!.url, 'http://facial:8000/reconocer-rostro')
    assert.equal((visto!.init!.headers as Record<string, string>)['X-Internal-Api-Key'], 'clave-interna')
    assert.ok(visto!.init!.body instanceof FormData)
  })

  it('propaga el detalle real de FastAPI (p. ej. duplicado 409)', async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ detail: 'El rostro ya está asociado al empleado 200.' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch
    await assert.rejects(
      registrarFotoBiometrica(config, { numeroEmpleado: '1', nombre: 'Ana', area: '', sede: '' }, jpeg, fakeFetch),
      (e: unknown) => e instanceof ErrorServicioFacial && e.status === 409 && /200/.test(e.message),
    )
  })

  it('no expone errores de autenticación interna y exige la clave configurada', async () => {
    const rechazo = (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch
    await assert.rejects(reconocerRostro(config, jpeg, rechazo), (e: unknown) => e instanceof ErrorServicioFacial && e.status === 503)
    await assert.rejects(
      reconocerRostro({ ...config, apiKey: '' }, jpeg, rechazo),
      (e: unknown) => e instanceof ErrorServicioFacial && e.status === 503 && /AIFA_FACIAL_API_KEY/.test(e.message),
    )
    const caido = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    await assert.rejects(reconocerRostro(config, jpeg, caido), (e: unknown) => e instanceof ErrorServicioFacial && e.status === 503)
  })
})
