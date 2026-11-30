// Preparación de fotografías antes de enviarlas a Express: siempre JPEG real y
// de hasta 2 MB (WEBP/PNG se convierten; las grandes se redimensionan). Express
// vuelve a validar el contenido y el servicio facial exige JPEG ≤ 2 MB.

export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
export const MAX_PHOTO_DIMENSION = 1600;
const QUALITY_STEPS = [0.9, 0.82, 0.74, 0.66, 0.58];

/** Dimensiones que caben en `maxDimension` conservando la proporción (nunca amplía). */
export function fitWithin(
  width: number,
  height: number,
  maxDimension = MAX_PHOTO_DIMENSION,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Bytes reales que representa un data URL en base64. */
export function dataUrlByteSize(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1).replace(/\s+/g, '');
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/** true si el data URL ya es un JPEG aceptable (tipo declarado y tamaño). */
export function isAcceptableJpegDataUrl(dataUrl: string, maxBytes = MAX_PHOTO_BYTES): boolean {
  return /^data:image\/jpeg;base64,/i.test(dataUrl) && dataUrlByteSize(dataUrl) <= maxBytes;
}

async function toBlob(photo: string | Blob): Promise<Blob> {
  if (typeof photo !== 'string') return photo;
  const dataUrl = photo.startsWith('data:') ? photo : `data:image/jpeg;base64,${photo}`;
  const response = await fetch(dataUrl).catch(() => null);
  if (!response?.ok) throw new Error('No se pudo leer la fotografía.');
  return response.blob();
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer la fotografía.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Devuelve la foto como data URL JPEG de hasta `maxBytes`. Convierte WEBP/PNG
 * y redimensiona/recomprime las imágenes grandes con un `<canvas>`.
 */
export async function prepareJpegPhoto(
  photo: string | Blob,
  maxBytes = MAX_PHOTO_BYTES,
): Promise<string> {
  if (typeof photo === 'string' && isAcceptableJpegDataUrl(photo, maxBytes)) return photo;

  const blob = await toBlob(photo);
  if (blob.type && !blob.type.startsWith('image/')) {
    throw new Error('El archivo seleccionado no es una imagen.');
  }
  if (blob.type === 'image/jpeg' && blob.size <= maxBytes) return blobToDataUrl(blob);

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    throw new Error('No se pudo abrir la fotografía (formato no compatible).');
  }

  try {
    let { width, height } = fitWithin(bitmap.width, bitmap.height);
    for (let attempt = 0; attempt < 4; attempt++) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No se pudo preparar la fotografía.');
      context.drawImage(bitmap, 0, 0, width, height);
      for (const quality of QUALITY_STEPS) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrlByteSize(dataUrl) <= maxBytes) return dataUrl;
      }
      // Aún muy pesada: reducir dimensiones y reintentar
      ({ width, height } = fitWithin(width, height, Math.round(Math.max(width, height) * 0.75)));
    }
    throw new Error('No se pudo reducir la fotografía a 2 MB. Use una imagen más pequeña.');
  } finally {
    bitmap.close();
  }
}
