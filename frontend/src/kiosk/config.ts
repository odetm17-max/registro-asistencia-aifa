const configuredAdmin = import.meta.env.VITE_ADMIN_URL;

/**
 * URL del panel Admin (destino por defecto al terminar o cancelar el registro
 * facial). En desarrollo se deduce del mismo host en el puerto 5173.
 */
export const ADMIN_URL =
  typeof configuredAdmin === 'string' && configuredAdmin.trim()
    ? configuredAdmin.trim()
    : `${window.location.protocol}//${window.location.hostname}:5173/`;

/** Orígenes adicionales permitidos como `returnUrl` (además de hosts locales y el host del Kiosco). */
export const ALLOWED_RETURN_ORIGINS = [ADMIN_URL];
