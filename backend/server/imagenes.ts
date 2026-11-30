// server/imagenes.ts — validación del CONTENIDO real de las imágenes recibidas.
//
// No basta con el prefijo `data:image/*` ni con la extensión: se decodifica el
// base64 de forma estricta y se comprueban los bytes de la firma (magic bytes)
// y el marcador de fin de JPEG. Express solo acepta JPEG (el frontend convierte
// WEBP/PNG y redimensiona antes de enviar), igual que el servicio facial.

export const MAX_FOTO_BYTES = 2 * 1024 * 1024

export type ResultadoImagen =
  | { ok: true; buffer: Buffer; tipo: 'image/jpeg' }
  | { ok: false; status: 400 | 413 | 415; mensaje: string }

const DATA_URL_RE = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)?;base64,/i
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/

export function tipoPorFirma(buffer: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png'
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP')
    return 'image/webp'
  return null
}

/** JPEG completo: firma inicial y marcador EOI (FF D9) al final (se toleran bytes nulos de relleno). */
function jpegCompleto(buffer: Buffer): boolean {
  let fin = buffer.length
  while (fin > 0 && buffer[fin - 1] === 0x00) fin--
  return fin >= 4 && buffer[fin - 2] === 0xff && buffer[fin - 1] === 0xd9
}

/**
 * Decodifica una fotografía enviada como data URL (o base64 puro) y exige un
 * JPEG real de hasta `maxBytes`.
 */
export function decodificarFotoJpeg(valor: unknown, maxBytes = MAX_FOTO_BYTES): ResultadoImagen {
  if (typeof valor !== 'string' || !valor.trim()) {
    return { ok: false, status: 400, mensaje: 'No se puede continuar sin fotografía.' }
  }
  const texto = valor.trim()
  const base64 = (DATA_URL_RE.test(texto) ? texto.replace(DATA_URL_RE, '') : texto).replace(/\s+/g, '')
  // Tamaño aproximado antes de decodificar (evita decodificar cargas enormes)
  if (Math.floor((base64.length * 3) / 4) > maxBytes + 3) {
    return { ok: false, status: 413, mensaje: `La fotografía supera el límite de ${Math.round(maxBytes / 1024 / 1024)} MB.` }
  }
  if (base64.length < 16 || base64.length % 4 !== 0 || !BASE64_RE.test(base64)) {
    return { ok: false, status: 400, mensaje: 'La fotografía no tiene un formato base64 válido.' }
  }
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.length > maxBytes) {
    return { ok: false, status: 413, mensaje: `La fotografía supera el límite de ${Math.round(maxBytes / 1024 / 1024)} MB.` }
  }
  const tipo = tipoPorFirma(buffer)
  if (tipo !== 'image/jpeg') {
    return {
      ok: false,
      status: 415,
      mensaje: tipo
        ? `Formato ${tipo} no aceptado: la fotografía debe enviarse como JPEG.`
        : 'El contenido no corresponde a una imagen JPEG real.',
    }
  }
  if (!jpegCompleto(buffer)) {
    return { ok: false, status: 415, mensaje: 'El archivo JPEG está incompleto o corrupto.' }
  }
  return { ok: true, buffer, tipo }
}
