// Reglas de cuentas de administrador: idénticas a Express
// (backend/server/validaciones.ts → validarEmailAdmin / clasificarIdentificadorLogin).

export const ADMIN_EMAIL_DOMAIN = 'carga-aerea.com';
export const ADMIN_EMAIL_MESSAGE = `El correo del administrador debe pertenecer al dominio @${ADMIN_EMAIL_DOMAIN}.`;
const INVALID_EMAIL_MESSAGE = 'Correo electrónico no válido.';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Correo normalizado (minúsculas, sin espacios externos). */
export function normalizeAdminEmail(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/** Mensaje de error o null si es un correo @carga-aerea.com válido. */
export function validateAdminEmail(value: string | null | undefined): string | null {
  const email = normalizeAdminEmail(value);
  if (!email || email.length > 150 || !EMAIL_RE.test(email)) return INVALID_EMAIL_MESSAGE;
  const domain = email.slice(email.lastIndexOf('@') + 1);
  return domain === ADMIN_EMAIL_DOMAIN ? null : ADMIN_EMAIL_MESSAGE;
}

/** true si el correo ya guardado cumple el dominio corporativo. */
export function isCorporateAdminEmail(value: string | null | undefined): boolean {
  return !!value && validateAdminEmail(value) === null;
}

/**
 * Valida lo escrito en "Usuario o correo" antes de enviar el login.
 * Con `@` debe ser un correo corporativo; sin `@` es un nombre de usuario.
 */
export function validateLoginIdentifier(value: string | null | undefined): string | null {
  const clean = (value ?? '').trim();
  if (!clean) return 'Ingrese su usuario o correo.';
  return clean.includes('@') ? validateAdminEmail(clean) : null;
}
