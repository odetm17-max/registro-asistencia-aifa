// Motivo de auditoría (correcciones, eliminaciones y bajas). Misma regla que
// Express (backend/server/validaciones.ts → validarMotivo).

export const REASON_MIN = 5;
export const REASON_MAX = 255;
export const REASON_MESSAGE = `El motivo es obligatorio (entre ${REASON_MIN} y ${REASON_MAX} caracteres).`;

/** Normaliza espacios y saltos de línea igual que Express. */
export function normalizeReason(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

/** Mensaje de error o null si el motivo es válido. */
export function validateReason(value: string | null | undefined): string | null {
  const length = normalizeReason(value).length;
  return length < REASON_MIN || length > REASON_MAX ? REASON_MESSAGE : null;
}
