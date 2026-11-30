import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { decodificarFotoJpeg, tipoPorFirma } from './imagenes.js'

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7), Buffer.from([0xff, 0xd9])])
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)])
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(40)])
const dataUrl = (buf: Buffer, mime = 'image/jpeg') => `data:${mime};base64,${buf.toString('base64')}`

describe('tipoPorFirma', () => {
  it('detecta JPEG, PNG y WEBP por sus bytes, no por la extensión', () => {
    assert.equal(tipoPorFirma(jpeg), 'image/jpeg')
    assert.equal(tipoPorFirma(png), 'image/png')
    assert.equal(tipoPorFirma(webp), 'image/webp')
    assert.equal(tipoPorFirma(Buffer.from('<svg></svg>')), null)
  })
})

describe('decodificarFotoJpeg', () => {
  it('acepta un JPEG real como data URL o base64 puro', () => {
    const r = decodificarFotoJpeg(dataUrl(jpeg))
    assert.equal(r.ok, true)
    assert.equal(r.ok && r.buffer.length, jpeg.length)
    assert.equal(decodificarFotoJpeg(jpeg.toString('base64')).ok, true)
  })

  it('rechaza contenido que no es JPEG aunque el prefijo diga image/jpeg', () => {
    const r = decodificarFotoJpeg(dataUrl(Buffer.from('<script>alert(1)</script>'.repeat(4))))
    assert.deepEqual(r.ok ? null : r.status, 415)
    const conWebp = decodificarFotoJpeg(dataUrl(webp, 'image/jpeg'))
    assert.equal(!conWebp.ok && conWebp.status, 415)
    assert.match(!conWebp.ok ? conWebp.mensaje : '', /image\/webp/)
  })

  it('rechaza JPEG truncado, base64 inválido, vacío y cargas mayores al límite', () => {
    const truncado = jpeg.subarray(0, jpeg.length - 2)
    assert.equal(!decodificarFotoJpeg(dataUrl(truncado)).ok && 415, 415)
    const invalido = decodificarFotoJpeg('data:image/jpeg;base64,@@@@####$$$$%%%%')
    assert.equal(!invalido.ok && invalido.status, 400)
    assert.equal(!decodificarFotoJpeg('').ok, true)
    assert.equal(!decodificarFotoJpeg(undefined).ok, true)
    const grande = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(3 * 1024 * 1024), Buffer.from([0xff, 0xd9])])
    const r = decodificarFotoJpeg(dataUrl(grande))
    assert.equal(!r.ok && r.status, 413)
  })
})
