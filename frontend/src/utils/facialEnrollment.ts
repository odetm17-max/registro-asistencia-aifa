// Enlace Admin (:5173) ↔ Kiosco (:5174) para el registro del rostro base.
// Funciones puras (reciben URLs como texto) para poder probarlas sin navegador.

import { validateEmployeeNumber } from './employeeValidation';

export const ENROLLMENT_MODE = 'registro-facial';
export const ENROLLMENT_STEPS_TOTAL = 3;

export type EnrollmentOutcome = 'completado' | 'cancelado';

export interface EnrollmentRequest {
  employeeNumber: string;
  /** URL validada a la que se vuelve al terminar o cancelar. */
  returnUrl: string;
  /**
   * Autorización firmada por Express (token de enrolamiento). Viaja en el
   * fragmento `#token=` para no llegar a servidores, logs ni encabezados Referer.
   */
  token: string;
}

export interface EnrollmentResult {
  outcome: EnrollmentOutcome;
  employeeNumber: string;
  captures: number;
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

/** URL del Kiosco en modo registro facial, con la autorización en el fragmento. */
export function buildKioskEnrollmentUrl(
  kioskBaseUrl: string,
  employeeNumber: string,
  returnUrl: string,
  token: string,
): string {
  const url = new URL(kioskBaseUrl);
  url.searchParams.set('modo', ENROLLMENT_MODE);
  url.searchParams.set('empleado', employeeNumber);
  url.searchParams.set('returnUrl', returnUrl);
  url.hash = new URLSearchParams({ token }).toString();
  return url.toString();
}

/** La misma URL sin el fragmento (para quitar el token de la barra y del historial). */
export function stripEnrollmentToken(currentUrl: string): string {
  const url = new URL(currentUrl);
  url.hash = '';
  return url.toString();
}

/**
 * Acepta `returnUrl` solo si es http(s) y su host es local, el mismo host del
 * Kiosco o un origen configurado (VITE_ADMIN_URL). Evita redirecciones abiertas
 * hacia sitios externos o esquemas como `javascript:`.
 */
export function resolveReturnUrl(
  raw: string | null | undefined,
  options: { currentUrl: string; allowedOrigins?: string[]; fallbackUrl: string },
): string {
  if (!raw) return options.fallbackUrl;
  let candidate: URL;
  try {
    // Sin base: una ruta relativa no es válida (siempre se envía una URL absoluta)
    candidate = new URL(raw);
  } catch {
    return options.fallbackUrl;
  }
  if (candidate.protocol !== 'http:' && candidate.protocol !== 'https:') {
    return options.fallbackUrl;
  }
  if (candidate.username || candidate.password) return options.fallbackUrl;

  const current = new URL(options.currentUrl);
  const allowedOrigins = (options.allowedOrigins ?? [])
    .map((origin) => {
      try {
        return new URL(origin).origin;
      } catch {
        return null;
      }
    })
    .filter((origin): origin is string => !!origin);

  const allowed =
    LOCAL_HOSTNAMES.has(candidate.hostname) ||
    candidate.hostname === current.hostname ||
    allowedOrigins.includes(candidate.origin);
  return allowed ? candidate.toString() : options.fallbackUrl;
}

/** Lee el modo registro facial de la query del Kiosco (o null si no aplica). */
export function parseEnrollmentRequest(
  currentUrl: string,
  options: { allowedOrigins?: string[]; fallbackReturnUrl: string },
): EnrollmentRequest | { error: string; returnUrl: string } | null {
  const url = new URL(currentUrl);
  if (url.searchParams.get('modo') !== ENROLLMENT_MODE) return null;

  const returnUrl = resolveReturnUrl(url.searchParams.get('returnUrl'), {
    currentUrl,
    allowedOrigins: options.allowedOrigins,
    fallbackUrl: options.fallbackReturnUrl,
  });
  const employeeNumber = (url.searchParams.get('empleado') ?? '').trim();
  const numberError = validateEmployeeNumber(employeeNumber);
  if (numberError) return { error: numberError, returnUrl };
  // Sin autorización del Admin no hay modo de registro facial
  const token = new URLSearchParams(url.hash.replace(/^#/, '')).get('token')?.trim() ?? '';
  if (!token) {
    return {
      error: 'Falta la autorización del administrador. Inicie el registro facial desde el panel Admin.',
      returnUrl,
    };
  }
  return { employeeNumber, returnUrl, token };
}

/** `returnUrl` con el resultado del registro para que el Admin lo muestre. */
export function buildReturnUrlWithResult(returnUrl: string, result: EnrollmentResult): string {
  const url = new URL(returnUrl);
  url.searchParams.set('registroFacial', result.outcome);
  url.searchParams.set('empleado', result.employeeNumber);
  url.searchParams.set('capturas', String(result.captures));
  return url.toString();
}

/**
 * Resultado que trae la URL del Admin al volver del Kiosco, y la misma URL sin
 * esos parámetros (para limpiarla con history.replaceState).
 */
export function readEnrollmentResult(
  currentUrl: string,
): { result: EnrollmentResult | null; cleanUrl: string } {
  const url = new URL(currentUrl);
  const outcome = url.searchParams.get('registroFacial');
  const employeeNumber = url.searchParams.get('empleado') ?? '';
  const captures = Number(url.searchParams.get('capturas') ?? '0');
  for (const key of ['registroFacial', 'empleado', 'capturas']) url.searchParams.delete(key);
  const cleanUrl = url.toString();

  if ((outcome !== 'completado' && outcome !== 'cancelado') || validateEmployeeNumber(employeeNumber)) {
    return { result: null, cleanUrl };
  }
  return {
    result: {
      outcome,
      employeeNumber,
      captures: Number.isInteger(captures) && captures >= 0 ? Math.min(captures, ENROLLMENT_STEPS_TOTAL) : 0,
    },
    cleanUrl,
  };
}
