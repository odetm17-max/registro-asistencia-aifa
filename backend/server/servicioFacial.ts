// server/servicioFacial.ts — cliente Express → microservicio facial (FastAPI).
//
// FastAPI ya no es accesible desde el navegador: solo Express le habla, con la
// cabecera X-Internal-Api-Key (AIFA_FACIAL_API_KEY). Los errores de FastAPI se
// traducen a { status, mensaje } con el detalle real (0 rostros, duplicado…).

export interface ConfigServicioFacial {
  baseUrl: string
  apiKey: string
  timeoutMs?: number
}

export interface ResultadoReconocimiento {
  matched: boolean
  numero_empleado: string | null
  nombre: string | null
  estado: 'ACTIVO' | 'INACTIVO' | null
  distancia: number | null
  umbral: number | null
  puede_registrar_asistencia: boolean | null
}

export class ErrorServicioFacial extends Error {
  status: number
  constructor(status: number, mensaje: string) {
    super(mensaje)
    this.name = 'ErrorServicioFacial'
    this.status = status
  }
}

type Fetch = typeof fetch

function detalle(body: unknown, status: number): string {
  if (body && typeof body === 'object' && 'detail' in body) {
    const d = (body as { detail: unknown }).detail
    if (typeof d === 'string') return d
    if (Array.isArray(d)) {
      const msgs = d.map((x) => (x && typeof x === 'object' && 'msg' in x ? String(x.msg) : '')).filter(Boolean)
      if (msgs.length) return msgs.join(' ')
    }
  }
  return `El servicio facial respondió con error ${status}.`
}

async function llamar(
  config: ConfigServicioFacial,
  ruta: string,
  form: FormData,
  fetchImpl: Fetch,
): Promise<unknown> {
  if (!config.apiKey) {
    throw new ErrorServicioFacial(503, 'El servicio facial no está configurado (falta AIFA_FACIAL_API_KEY).')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), config.timeoutMs ?? 60_000)
  let res: Response
  try {
    res = await fetchImpl(`${config.baseUrl.replace(/\/+$/, '')}${ruta}`, {
      method: 'POST',
      headers: { 'X-Internal-Api-Key': config.apiKey },
      body: form,
      signal: controller.signal,
    })
  } catch (error) {
    const abortado = error instanceof Error && error.name === 'AbortError'
    throw new ErrorServicioFacial(
      abortado ? 504 : 503,
      abortado
        ? 'El reconocimiento facial tardó demasiado. Intente de nuevo.'
        : 'El servicio de reconocimiento facial no está disponible.',
    )
  } finally {
    clearTimeout(timer)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) {
    // 401/403 internos = configuración incorrecta de la clave; no se expone al cliente
    if (res.status === 401 || res.status === 403) {
      throw new ErrorServicioFacial(503, 'El servicio facial rechazó la autenticación interna.')
    }
    throw new ErrorServicioFacial(res.status >= 500 ? 503 : res.status, detalle(body, res.status))
  }
  return body
}

function formConFoto(jpeg: Buffer): FormData {
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'fotografia.jpg')
  return form
}

/** Identifica al empleado de la fotografía (exactamente un rostro). */
export async function reconocerRostro(
  config: ConfigServicioFacial,
  jpeg: Buffer,
  fetchImpl: Fetch = fetch,
): Promise<ResultadoReconocimiento> {
  const body = (await llamar(config, '/reconocer-rostro', formConFoto(jpeg), fetchImpl)) as Partial<ResultadoReconocimiento> | null
  if (!body || typeof body.matched !== 'boolean') {
    throw new ErrorServicioFacial(503, 'El servicio facial devolvió una respuesta inválida.')
  }
  return {
    matched: body.matched,
    numero_empleado: typeof body.numero_empleado === 'string' ? body.numero_empleado : null,
    nombre: typeof body.nombre === 'string' ? body.nombre : null,
    estado: body.estado === 'ACTIVO' || body.estado === 'INACTIVO' ? body.estado : null,
    distancia: typeof body.distancia === 'number' ? body.distancia : null,
    umbral: typeof body.umbral === 'number' ? body.umbral : null,
    puede_registrar_asistencia: typeof body.puede_registrar_asistencia === 'boolean' ? body.puede_registrar_asistencia : null,
  }
}

/** Agrega una referencia facial al empleado (FastAPI valida rostro único y duplicados). */
export async function registrarFotoBiometrica(
  config: ConfigServicioFacial,
  datos: { numeroEmpleado: string; nombre: string; area: string; sede: string },
  jpeg: Buffer,
  fetchImpl: Fetch = fetch,
): Promise<{ registroId: string | null }> {
  const form = formConFoto(jpeg)
  form.append('numero_empleado', datos.numeroEmpleado)
  form.append('nombre', datos.nombre)
  form.append('area', datos.area || 'Sin asignar')
  form.append('sede', datos.sede || 'Sin asignar')
  const body = (await llamar(config, '/registros-fotograficos', form, fetchImpl)) as { registro_id?: unknown } | null
  return { registroId: typeof body?.registro_id === 'string' ? body.registro_id : null }
}
