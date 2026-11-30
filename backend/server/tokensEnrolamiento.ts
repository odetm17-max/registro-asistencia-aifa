// server/tokensEnrolamiento.ts — autorización temporal para registrar un rostro en el Kiosco.
//
// El Kiosco es público y no tiene sesión de administrador. Para enrolar, un
// admin autenticado pide en Express un token firmado, de corta duración, ligado
// a UN empleado y a su propia cuenta. El token:
//   - tiene audiencia propia ('kiosco-enrolamiento') y `tipo`, de modo que NO
//     sirve como sesión de administrador (y un JWT de admin no sirve aquí);
//   - expira en pocos minutos y admite un número limitado de capturas (jti).

import jwt from 'jsonwebtoken'
import { randomUUID } from 'node:crypto'

export const AUDIENCIA_ENROLAMIENTO = 'kiosco-enrolamiento'
export const TIPO_ENROLAMIENTO = 'ENROLAMIENTO_FACIAL'
export const DURACION_ENROLAMIENTO_SEG = 10 * 60
export const MAX_CAPTURAS_POR_TOKEN = 3

export interface DatosEnrolamiento {
  numeroEmpleado: string
  adminId: string
  jti: string
  expiraEn: number
}

export function emitirTokenEnrolamiento(
  secreto: string,
  datos: { numeroEmpleado: string; adminId: string },
  duracionSeg = DURACION_ENROLAMIENTO_SEG,
): { token: string; expiraEn: number; jti: string } {
  const jti = randomUUID()
  const token = jwt.sign(
    { tipo: TIPO_ENROLAMIENTO, numeroEmpleado: datos.numeroEmpleado, adminId: datos.adminId },
    secreto,
    { expiresIn: duracionSeg, audience: AUDIENCIA_ENROLAMIENTO, jwtid: jti },
  )
  const { exp } = jwt.decode(token) as { exp: number }
  return { token, expiraEn: exp * 1000, jti }
}

/** Datos del token o null si es inválido, expiró o no es de enrolamiento. */
export function verificarTokenEnrolamiento(secreto: string, token: string): DatosEnrolamiento | null {
  try {
    const p = jwt.verify(token, secreto, { audience: AUDIENCIA_ENROLAMIENTO }) as Record<string, unknown>
    if (
      p.tipo !== TIPO_ENROLAMIENTO ||
      typeof p.numeroEmpleado !== 'string' ||
      typeof p.adminId !== 'string' ||
      typeof p.jti !== 'string' ||
      typeof p.exp !== 'number'
    ) {
      return null
    }
    return { numeroEmpleado: p.numeroEmpleado, adminId: p.adminId, jti: p.jti, expiraEn: p.exp * 1000 }
  } catch {
    return null
  }
}

/** Un JWT de enrolamiento (o cualquier token con `tipo`/`aud`) nunca es sesión de admin. */
export function esPayloadDeSesionAdmin(payload: unknown): payload is { id: string } {
  if (!payload || typeof payload !== 'object') return false
  const p = payload as Record<string, unknown>
  return typeof p.id === 'string' && p.tipo === undefined && p.aud === undefined
}

/** Contador de capturas exitosas por token (en memoria; los tokens viven 10 min). */
export class ContadorCapturas {
  private usos = new Map<string, { count: number; expira: number }>()

  disponibles(jti: string, ahora = Date.now()): number {
    this.limpiar(ahora)
    return MAX_CAPTURAS_POR_TOKEN - (this.usos.get(jti)?.count ?? 0)
  }

  registrar(jti: string, expira: number): number {
    const actual = this.usos.get(jti) ?? { count: 0, expira }
    actual.count++
    this.usos.set(jti, actual)
    return actual.count
  }

  private limpiar(ahora: number) {
    for (const [jti, uso] of this.usos) if (uso.expira < ahora) this.usos.delete(jti)
  }
}
