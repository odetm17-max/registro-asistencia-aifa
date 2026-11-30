// Reglas de datos del empleado: idénticas a Express (backend/server/validaciones.ts)
// y al servicio facial (app.py), para que un empleado guardado pueda registrar
// su biometría sin un 422 posterior.

export const EMPLOYEE_NUMBER_MESSAGE =
  'El número de empleado debe contener únicamente dígitos del 0 al 9 (máximo 50; se conservan los ceros iniciales).';
export const FULL_NAME_MESSAGE =
  'El nombre solo puede contener letras, espacios, puntos, guiones y apóstrofes (máximo 200).';

const EMPLOYEE_NUMBER_RE = /^\d{1,50}$/;
const FULL_NAME_RE = /^[\p{L}\s.\-'’]+$/u;
const HAS_LETTER_RE = /\p{L}/u;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;

/** Mensaje de error o null si el número es válido. */
export function validateEmployeeNumber(value: string | null | undefined): string | null {
  const clean = (value ?? '').trim();
  if (!clean) return 'El número de empleado es requerido.';
  return EMPLOYEE_NUMBER_RE.test(clean) ? null : EMPLOYEE_NUMBER_MESSAGE;
}

/** Mensaje de error o null si el nombre es válido. */
export function validateFullName(value: string | null | undefined): string | null {
  const raw = value ?? '';
  const clean = raw.trim();
  if (!clean) return 'El nombre completo es requerido.';
  if (CONTROL_RE.test(raw)) return 'El nombre contiene caracteres de control no permitidos.';
  if (clean.length > 200 || !FULL_NAME_RE.test(clean) || !HAS_LETTER_RE.test(clean)) {
    return FULL_NAME_MESSAGE;
  }
  return null;
}
