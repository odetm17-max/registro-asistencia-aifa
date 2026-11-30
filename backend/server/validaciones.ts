// server/validaciones.ts — reglas de datos compartidas por los endpoints.
//
// Deben coincidir con el microservicio facial (servicio-reconocimiento-facial/app.py)
// y con frontend/src/utils/employeeValidation.ts, para que un empleado que Express
// acepta también pueda registrar su biometría.

import { createHash, randomInt, timingSafeEqual } from 'node:crypto'

export type Validacion = { ok: true; valor: string } | { ok: false; mensaje: string }

const CONTROL_RE = /[\u0000-\u001f\u007f]/

// ------------------------------------------------------------
// Empleados
// ------------------------------------------------------------

export const NUMERO_EMPLEADO_MAX = 50
export const NOMBRE_MAX = 200

export const MENSAJE_NUMERO_EMPLEADO =
  'El número de empleado debe contener únicamente dígitos del 0 al 9 (máximo 50; se conservan los ceros iniciales).'
export const MENSAJE_NOMBRE =
  'El nombre solo puede contener letras, espacios, puntos, guiones y apóstrofes (máximo 200).'

const NUMERO_EMPLEADO_RE = /^\d{1,50}$/
// Letras Unicode (incluye acentos y ñ), espacios y . - ' ’
const NOMBRE_RE = /^[\p{L}\s.\-'’]+$/u
const TIENE_LETRA_RE = /\p{L}/u

export function validarNumeroEmpleado(valor: unknown): Validacion {
  if (typeof valor !== 'string' && typeof valor !== 'number') {
    return { ok: false, mensaje: 'El número de empleado es requerido.' }
  }
  const limpio = String(valor).trim()
  if (!limpio) return { ok: false, mensaje: 'El número de empleado es requerido.' }
  if (!NUMERO_EMPLEADO_RE.test(limpio)) return { ok: false, mensaje: MENSAJE_NUMERO_EMPLEADO }
  return { ok: true, valor: limpio }
}

export function validarNombreCompleto(valor: unknown): Validacion {
  if (typeof valor !== 'string') return { ok: false, mensaje: 'El nombre completo es requerido.' }
  const limpio = valor.trim()
  if (!limpio) return { ok: false, mensaje: 'El nombre completo es requerido.' }
  if (CONTROL_RE.test(valor)) return { ok: false, mensaje: 'El nombre contiene caracteres de control no permitidos.' }
  if (limpio.length > NOMBRE_MAX || !NOMBRE_RE.test(limpio) || !TIENE_LETRA_RE.test(limpio)) {
    return { ok: false, mensaje: MENSAJE_NOMBRE }
  }
  return { ok: true, valor: limpio }
}

// ------------------------------------------------------------
// Auditoría: motivo de correcciones, eliminaciones y bajas
// ------------------------------------------------------------

export const MOTIVO_MIN = 5
export const MOTIVO_MAX = 255
export const MENSAJE_MOTIVO = `El motivo es obligatorio (entre ${MOTIVO_MIN} y ${MOTIVO_MAX} caracteres).`

export function validarMotivo(valor: unknown): Validacion {
  if (typeof valor !== 'string') return { ok: false, mensaje: MENSAJE_MOTIVO }
  // Se normalizan saltos de línea y espacios repetidos para la bitácora.
  const limpio = valor.replace(/\s+/g, ' ').trim()
  if (limpio.length < MOTIVO_MIN || limpio.length > MOTIVO_MAX) return { ok: false, mensaje: MENSAJE_MOTIVO }
  if (CONTROL_RE.test(limpio)) return { ok: false, mensaje: 'El motivo contiene caracteres de control no permitidos.' }
  return { ok: true, valor: limpio }
}

export type EstadoEmpleado = 'ACTIVO' | 'INACTIVO'

export type DatosBaja = { fechaBaja?: Date | null; motivoBaja?: string | null }

/**
 * Columnas de baja lógica a escribir según la transición de estado
 * (CHECK chk_empleado_baja_inactivo: un ACTIVO no puede tener fecha/motivo de baja).
 *  - → ACTIVO: limpia fecha y motivo.
 *  - ACTIVO/alta → INACTIVO: exige motivo y registra la fecha.
 *  - INACTIVO → INACTIVO: conserva la fecha; si llega un motivo válido lo actualiza.
 */
export function transicionEstado(
  anterior: EstadoEmpleado | null,
  nuevo: EstadoEmpleado,
  motivo: unknown,
  ahora: Date = new Date(),
): { ok: true; datos: DatosBaja } | { ok: false; mensaje: string } {
  if (nuevo === 'ACTIVO') return { ok: true, datos: { fechaBaja: null, motivoBaja: null } }

  const motivoValido = validarMotivo(motivo)
  if (anterior === 'INACTIVO') {
    if (motivo === undefined || motivo === null || motivo === '') return { ok: true, datos: {} }
    return motivoValido.ok
      ? { ok: true, datos: { motivoBaja: motivoValido.valor } }
      : { ok: false, mensaje: `Motivo de baja no válido. ${motivoValido.mensaje}` }
  }
  if (!motivoValido.ok) return { ok: false, mensaje: `Para dar de baja indique el motivo. ${motivoValido.mensaje}` }
  return { ok: true, datos: { fechaBaja: ahora, motivoBaja: motivoValido.valor } }
}

// ------------------------------------------------------------
// Cuentas de administrador
// ------------------------------------------------------------

// Misma regla que frontend/src/utils/passwordSecurity.ts
export const PASSWORD_REGLA =
  'La contraseña debe tener al menos 8 caracteres e incluir mayúscula, minúscula, número y carácter especial.'
const ESPECIAL_RE = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/

export function passwordSegura(p: string): boolean {
  return p.length >= 8 && /[A-Z]/.test(p) && /[a-z]/.test(p) && /\d/.test(p) && ESPECIAL_RE.test(p)
}

export const EMAIL_MAX = 150
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

/** Email normalizado en minúsculas (columna administradores.email, UNIQUE). */
export function validarEmail(valor: unknown): Validacion {
  if (typeof valor !== 'string') return { ok: false, mensaje: 'Correo electrónico no válido.' }
  const limpio = valor.trim().toLowerCase()
  if (!limpio || limpio.length > EMAIL_MAX || !EMAIL_RE.test(limpio)) {
    return { ok: false, mensaje: 'Correo electrónico no válido.' }
  }
  return { ok: true, valor: limpio }
}

/** Único dominio permitido para correos de administrador. */
export const ADMIN_EMAIL_DOMAIN = 'carga-aerea.com'
export const MENSAJE_EMAIL_ADMIN = `El correo del administrador debe pertenecer al dominio @${ADMIN_EMAIL_DOMAIN}.`

/**
 * Correo de administrador: válido, en minúsculas, sin espacios y EXACTAMENTE
 * del dominio corporativo (no se aceptan subdominios ni dominios parecidos).
 */
export function validarEmailAdmin(valor: unknown): Validacion {
  const base = validarEmail(valor)
  if (!base.ok) return base
  const dominio = base.valor.slice(base.valor.lastIndexOf('@') + 1)
  if (dominio !== ADMIN_EMAIL_DOMAIN) return { ok: false, mensaje: MENSAJE_EMAIL_ADMIN }
  return base
}

export type IdentificadorLogin =
  | { tipo: 'username'; valor: string }
  | { tipo: 'email'; valor: string }

/**
 * Lo que el administrador escribe en "Usuario o correo". Con `@` se trata como
 * correo (normalizado en minúsculas); sin `@`, como nombre de usuario exacto.
 * Devuelve null si el correo no es corporativo: el login responde igual que
 * con credenciales incorrectas, sin revelar si la cuenta existe.
 */
export function clasificarIdentificadorLogin(valor: unknown): IdentificadorLogin | null {
  if (typeof valor !== 'string') return null
  const limpio = valor.trim()
  if (!limpio) return null
  if (!limpio.includes('@')) return { tipo: 'username', valor: limpio }
  const email = validarEmailAdmin(limpio)
  return email.ok ? { tipo: 'email', valor: email.valor } : null
}

// Sin caracteres ambiguos (0/O, 1/l/I) para dictarla o copiarla sin errores.
const MAYUSCULAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const MINUSCULAS = 'abcdefghijkmnpqrstuvwxyz'
const DIGITOS = '23456789'
const ESPECIALES = '!@#$%*-_?'

/**
 * Contraseña temporal criptográficamente aleatoria (crypto.randomInt) que
 * siempre cumple PASSWORD_REGLA: al menos una de cada clase.
 */
export function generarPasswordTemporal(longitud = 12): string {
  const largo = Math.max(8, longitud)
  const elegir = (conjunto: string) => conjunto[randomInt(conjunto.length)]
  const todos = MAYUSCULAS + MINUSCULAS + DIGITOS + ESPECIALES
  const caracteres = [elegir(MAYUSCULAS), elegir(MINUSCULAS), elegir(DIGITOS), elegir(ESPECIALES)]
  while (caracteres.length < largo) caracteres.push(elegir(todos))
  // Fisher–Yates con el mismo generador seguro
  for (let i = caracteres.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]]
  }
  return caracteres.join('')
}

/**
 * Compara el código institucional de registro en tiempo constante (sobre el
 * SHA-256 de ambos valores para igualar longitudes). Sin código configurado
 * nunca coincide: el registro queda deshabilitado.
 */
export function codigoCoincide(recibido: unknown, configurado: string | null | undefined): boolean {
  if (typeof recibido !== 'string' || !configurado) return false
  const a = createHash('sha256').update(recibido.trim()).digest()
  const b = createHash('sha256').update(configurado).digest()
  return timingSafeEqual(a, b)
}
