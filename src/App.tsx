import { useRef, useState } from 'react'
import { Routes, Route, Link } from 'react-router-dom'
import './App.css'
import AdminLogin from './AdminLogin.tsx'
import AdminPanel from './AdminPanel.tsx'

// ============================================================
// TIPOS
// ============================================================
type Empleado = {
  numeroEmpleado: string
  nombre: string
  sede: string
  area: string
  estado: 'ACTIVO' | 'INACTIVO'
  fechaRegistro: string
}

type TipoEvento =
  | 'ENTRADA'
  | 'SALIDA_A_COMIDA'
  | 'REGRESO_DE_COMIDA'
  | 'SALIDA'

const SECUENCIA: TipoEvento[] = [
  'ENTRADA',
  'SALIDA_A_COMIDA',
  'REGRESO_DE_COMIDA',
  'SALIDA',
]

const ETIQUETAS: Record<TipoEvento, string> = {
  ENTRADA: 'ENTRADA',
  SALIDA_A_COMIDA: 'SALIDA A COMIDA',
  REGRESO_DE_COMIDA: 'REGRESO DE COMIDA',
  SALIDA: 'SALIDA',
}

// ============================================================
// CAPA DE CONEXIÓN CON EL SERVIDOR (PostgreSQL/Prisma)
// ============================================================
const API_BASE = '' // usa proxy vite /api -> http://localhost:3001 en dev

async function buscarEmpleadoEnServidor(numeroEmpleado: string): Promise<Empleado | null> {
  try {
    const res = await fetch(`${API_BASE}/api/empleados/${encodeURIComponent(numeroEmpleado)}`)
    if (res.ok) {
      const data = await res.json()
      return {
        numeroEmpleado: data.numeroEmpleado,
        nombre: data.nombre,
        sede: data.sede,
        area: data.area,
        estado: data.estado,
        fechaRegistro: typeof data.fechaRegistro === 'string' ? data.fechaRegistro.split('T')[0] : data.fechaRegistro,
      }
    }
    if (res.status === 404) {
      return null
    }
    // Otro error HTTP: tratar como fallo de conexión
    throw new Error('Error de conexión con el servidor.')
  } catch {
    throw new Error('Error de conexión con el servidor. Verifique su conexión.')
  }
}

async function consultarSiguienteEventoServidor(
  numeroEmpleado: string
): Promise<{ siguiente: TipoEvento | 'JORNADA_COMPLETADA'; fecha: string; hora: string }> {
  const res = await fetch(`${API_BASE}/api/asistencias/hoy/${encodeURIComponent(numeroEmpleado)}`)
  if (!res.ok) throw new Error('No se pudo consultar asistencias')
  const data = await res.json()
  const siguiente = data.siguiente as TipoEvento | 'JORNADA_COMPLETADA'
  // Fecha/hora del servidor: usar timestamp de última asistencia o hora actual del servidor
  // El backend no expone hora actual si no hay asistencias, usamos hora local como fallback visual
  // pero el registro real usa timestamp server en POST
  let fecha = new Date().toLocaleDateString('es-MX')
  let hora = new Date().toLocaleTimeString('es-MX')
  if (data.asistencias && data.asistencias.length > 0) {
    const last = data.asistencias[data.asistencias.length - 1]
    const d = new Date(last.timestamp)
    fecha = d.toLocaleDateString('es-MX')
    hora = d.toLocaleTimeString('es-MX')
  }
  return { siguiente, fecha, hora }
}

async function guardarAsistenciaEnServidor(payload: {
  numeroEmpleado: string
  fotoBase64: string
  tipo?: TipoEvento
}): Promise<{ mensaje: string; tipo: TipoEvento; siguiente: TipoEvento | 'JORNADA_COMPLETADA'; timestamp: string }> {
  const res = await fetch(`${API_BASE}/api/asistencias`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.mensaje || 'Error al registrar asistencia')
  }
  return data
}

async function solicitarActivacionEnServidor(numeroEmpleado: string) {
  const res = await fetch(`${API_BASE}/api/solicitudes-activacion`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ numeroEmpleado }),
  })
  const data = await res.json()
  if (!res.ok) {
    throw new Error(data.mensaje || 'Error al enviar la solicitud')
  }
  return data
}

// ============================================================
// COMPONENTE PRINCIPAL — Registro de asistencia (empleado)
// ============================================================
function EmpleadoApp() {
  const [numeroEmpleado, setNumeroEmpleado] = useState('')
  const [empleado, setEmpleado] = useState<Empleado | null>(null)
  const [mensaje, setMensaje] = useState('')
  const [tipoMensaje, setTipoMensaje] = useState<'error' | 'exito' | ''>('')
  const [siguienteEvento, setSiguienteEvento] = useState<
    TipoEvento | 'JORNADA_COMPLETADA' | null
  >(null)
  const [fechaServidor, setFechaServidor] = useState('')
  const [horaServidor, setHoraServidor] = useState('')
  const [fotoBase64, setFotoBase64] = useState<string | null>(null)
  const [camaraActiva, setCamaraActiva] = useState(false)
  const [videoListo, setVideoListo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [buscando, setBuscando] = useState(false)

  // Registro directo cuando no se encuentra el empleado
  const [numeroNoEncontrado, setNumeroNoEncontrado] = useState<string | null>(null)
  const [mostrarRegistro, setMostrarRegistro] = useState(false)
  const [formNombre, setFormNombre] = useState('')
  const [formSede, setFormSede] = useState('')
  const [formArea, setFormArea] = useState('')
  const [registrando, setRegistrando] = useState(false)

  // Solicitud de activación (empleado INACTIVO)
  const [solicitando, setSolicitando] = useState(false)
  const [solicitudEnviada, setSolicitudEnviada] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const limpiarBusqueda = () => {
    setEmpleado(null)
    setSiguienteEvento(null)
    setMensaje('')
    setTipoMensaje('')
    setFotoBase64(null)
    setNumeroNoEncontrado(null)
    setMostrarRegistro(false)
    setSolicitudEnviada(false)
    detenerCamara()
  }

  const consultarEmpleado = async () => {
    const numero = numeroEmpleado.trim()
    if (!numero) {
      setMensaje('Ingresa tu número de empleado.')
      setTipoMensaje('error')
      return
    }

    setBuscando(true)
    setMensaje('')
    setTipoMensaje('')
    setFotoBase64(null)
    setNumeroNoEncontrado(null)
    setMostrarRegistro(false)
    setSolicitudEnviada(false)
    detenerCamara()

    try {
      let encontrado: Empleado | null
      try {
        encontrado = await buscarEmpleadoEnServidor(numero)
      } catch {
        setEmpleado(null)
        setSiguienteEvento(null)
        setNumeroNoEncontrado(null)
        setMostrarRegistro(false)
        setMensaje('Error de conexión con el servidor. Verifique su conexión.')
        setTipoMensaje('error')
        return
      }

      if (!encontrado) {
        setEmpleado(null)
        setSiguienteEvento(null)
        setNumeroNoEncontrado(numero)
        setMostrarRegistro(false)
        setMensaje('Empleado no encontrado. Verifique el número de empleado.')
        setTipoMensaje('error')
        return
      }

      if (encontrado.estado === 'INACTIVO') {
        setEmpleado(encontrado)
        setSiguienteEvento(null)
        setNumeroNoEncontrado(null)
        setMostrarRegistro(false)
        setMensaje(
          'El empleado se encuentra inactivo y no puede registrar asistencia.'
        )
        setTipoMensaje('error')
        return
      }

      // Empleado activo -> mostrar datos y consultar siguiente evento al servidor
      setEmpleado(encontrado)
      setNumeroNoEncontrado(null)
      setMostrarRegistro(false)

      try {
        const { siguiente, fecha, hora } = await consultarSiguienteEventoServidor(encontrado.numeroEmpleado)
        setSiguienteEvento(siguiente)
        setFechaServidor(fecha)
        setHoraServidor(hora)

        if (siguiente === 'JORNADA_COMPLETADA') {
          setMensaje('¡Jornada completada!')
          setTipoMensaje('exito')
        } else {
          setMensaje('')
          setTipoMensaje('')
        }
      } catch {
        setMensaje('Error al consultar asistencias del día.')
        setTipoMensaje('error')
      }
    } finally {
      setBuscando(false)
    }
  }

  const abrirRegistro = () => {
    setMostrarRegistro(true)
    setFormNombre('')
    setFormSede('')
    setFormArea('')
    setMensaje('')
    setTipoMensaje('')
  }

  const registrarEmpleado = async () => {
    const numero = numeroNoEncontrado || numeroEmpleado.trim()
    if (!numero) {
      setMensaje('Número de empleado no válido.')
      setTipoMensaje('error')
      return
    }
    if (!formNombre.trim() || !formSede.trim() || !formArea.trim()) {
      setMensaje('Completa nombre, sede y área.')
      setTipoMensaje('error')
      return
    }

    setRegistrando(true)
    setMensaje('')
    setTipoMensaje('')
    try {
      const res = await fetch(`${API_BASE}/api/empleados/registro`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          numeroEmpleado: numero,
          nombre: formNombre.trim(),
          sede: formSede.trim(),
          area: formArea.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.mensaje || 'Error al registrar empleado')
      }

      // Crear empleado correctamente: queda INACTIVO y debe solicitar activación
      const nuevo: Empleado = {
        numeroEmpleado: data.numeroEmpleado,
        nombre: data.nombre,
        sede: data.sede,
        area: data.area,
        estado: data.estado,
        fechaRegistro: typeof data.fechaRegistro === 'string' ? data.fechaRegistro.split('T')[0] : data.fechaRegistro,
      }
      setEmpleado(nuevo)
      setNumeroNoEncontrado(null)
      setMostrarRegistro(false)
      setNumeroEmpleado(numero)

      // El empleado queda INACTIVO: debe solicitar activacion al administrador.
      // No se consulta el siguiente evento porque todavia no puede registrar asistencia.
      setMensaje('Empleado registrado correctamente. Se encuentra inactivo: usa "Solicitar activacion" para que el administrador lo active.')
      setTipoMensaje('exito')
      setSiguienteEvento('ENTRADA')
    } catch (e: any) {
      setMensaje(e.message || 'Error al registrar empleado')
      setTipoMensaje('error')
    } finally {
      setRegistrando(false)
    }
  }

  const solicitarActivacion = async () => {
    if (!empleado) return
    setSolicitando(true)
    try {
      await solicitarActivacionEnServidor(empleado.numeroEmpleado)
      setSolicitudEnviada(true)
      setMensaje('Solicitud enviada. El administrador revisará tu solicitud de activación.')
      setTipoMensaje('exito')
    } catch (e: any) {
      setMensaje(e.message || 'Error al enviar la solicitud.')
      setTipoMensaje('error')
    } finally {
      setSolicitando(false)
    }
  }

  const iniciarCamara = async () => {
    try {
      setVideoListo(false)
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user' },
        audio: false,
      })
      streamRef.current = stream
      setCamaraActiva(true)
      setMensaje('')
      setTipoMensaje('')

      await new Promise<void>((resolve) => setTimeout(resolve, 50))

      const video = videoRef.current
      if (!video) return

      video.srcObject = stream

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('timeout')), 5000)
        const onLoaded = () => {
          clearTimeout(timeout)
          resolve()
        }
        if (video.readyState >= 1 && video.videoWidth > 0) {
          clearTimeout(timeout)
          resolve()
        } else {
          video.onloadedmetadata = onLoaded
          video.onerror = () => {
            clearTimeout(timeout)
            reject(new Error('video error'))
          }
        }
      })

      await video.play()
      if (video.readyState < 2) {
        await new Promise<void>((r) => {
          video.oncanplay = () => r()
          setTimeout(() => r(), 500)
        })
      }
      setVideoListo(true)
    } catch {
      setMensaje(
        'No se pudo acceder a la cámara. Verifica los permisos del navegador.'
      )
      setTipoMensaje('error')
      detenerCamara()
    }
  }

  const detenerCamara = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setCamaraActiva(false)
    setVideoListo(false)
  }

  const capturarFoto = () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas) return

    if (video.readyState < 2) {
      setMensaje('Cámara aún cargando, espera a que aparezca la imagen y vuelve a intentar.')
      setTipoMensaje('error')
      return
    }

    const w = video.videoWidth
    const h = video.videoHeight
    const ancho = w > 0 ? w : video.clientWidth
    const alto = h > 0 ? h : video.clientHeight

    if (ancho === 0 || alto === 0) {
      setMensaje('No se pudo capturar la imagen. Reintenta abrir la cámara.')
      setTipoMensaje('error')
      return
    }

    canvas.width = ancho
    canvas.height = alto
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, ancho, alto)
    const base64 = canvas.toDataURL('image/jpeg', 0.8)
    setFotoBase64(base64)
    setMensaje('')
    setTipoMensaje('')
    detenerCamara()
  }

  const repetirFoto = () => {
    setFotoBase64(null)
    iniciarCamara()
  }

  const guardarAsistencia = async () => {
    if (!empleado || !siguienteEvento || siguienteEvento === 'JORNADA_COMPLETADA') return

    if (!fotoBase64) {
      setMensaje('No se puede registrar la asistencia sin fotografía.')
      setTipoMensaje('error')
      return
    }

    setGuardando(true)
    try {
      const data = await guardarAsistenciaEnServidor({
        numeroEmpleado: empleado.numeroEmpleado,
        fotoBase64,
        tipo: siguienteEvento,
      })

      setMensaje(data.mensaje || `Asistencia registrada: ${ETIQUETAS[data.tipo]}.`)
      setTipoMensaje('exito')
      setFotoBase64(null)

      // Actualizar siguiente evento desde el servidor (no decidir localmente)
      try {
        const { siguiente, fecha, hora } = await consultarSiguienteEventoServidor(empleado.numeroEmpleado)
        setSiguienteEvento(siguiente)
        // Usar timestamp del servidor si viene, sino fecha consultada
        if (data.timestamp) {
          const d = new Date(data.timestamp)
          setFechaServidor(d.toLocaleDateString('es-MX'))
          setHoraServidor(d.toLocaleTimeString('es-MX'))
        } else {
          setFechaServidor(fecha)
          setHoraServidor(hora)
        }
        if (siguiente === 'JORNADA_COMPLETADA') {
          setMensaje('¡Jornada completada!')
          setTipoMensaje('exito')
        }
      } catch {
        // Fallback: avanzar localmente si falla re-consulta
        const idx = SECUENCIA.indexOf(siguienteEvento)
        const proximo = idx + 1 < SECUENCIA.length ? SECUENCIA[idx + 1] : 'JORNADA_COMPLETADA'
        setSiguienteEvento(proximo)
        if (proximo === 'JORNADA_COMPLETADA') {
          setMensaje('¡Jornada completada!')
          setTipoMensaje('exito')
        }
      }
    } catch (e: any) {
      setMensaje(e.message || 'Error al registrar asistencia.')
      setTipoMensaje('error')
    } finally {
      setGuardando(false)
    }
  }

  const esJornadaCompletada = siguienteEvento === 'JORNADA_COMPLETADA'
  const puedeGuardar =
    empleado &&
    empleado.estado === 'ACTIVO' &&
    siguienteEvento &&
    siguienteEvento !== 'JORNADA_COMPLETADA' &&
    !guardando

  const esInactivo = empleado && empleado.estado === 'INACTIVO'

  return (
    <main className="pantalla-inicio">
      <div className="tarjeta-asistencia">
        <h1>Registro de Asistencia</h1>
        <p className="subtitulo">AIFA</p>

        {/* Paso 1: Número de empleado */}
        <div className="formulario">
          <label htmlFor="numeroEmpleado">Número de empleado</label>
          <input
            id="numeroEmpleado"
            type="text"
            placeholder="Ingresa tu número"
            value={numeroEmpleado}
            onChange={(e) => {
              setNumeroEmpleado(e.target.value)
              if (empleado || mensaje) limpiarBusqueda()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') consultarEmpleado()
            }}
          />
          <button type="button" onClick={consultarEmpleado} disabled={buscando}>
            {buscando ? 'Buscando...' : 'Buscar empleado'}
          </button>
        </div>

        {/* Mensajes del sistema */}
        {mensaje && (
          <p
            className={
              tipoMensaje === 'error' ? 'mensaje-error' : 'mensaje-exito'
            }
          >
            {mensaje}
          </p>
        )}

        {/* Empleado no encontrado -> opción de registro directo */}
        {numeroNoEncontrado && !mostrarRegistro && !empleado && (
          <div className="accion-extra" style={{ marginTop: 16 }}>
            <p className="evento-nota" style={{ marginBottom: 8 }}>¿Desea registrarse como nuevo empleado?</p>
            <button type="button" className="boton-secundario" onClick={abrirRegistro}>
              Registrarme
            </button>
          </div>
        )}

        {mostrarRegistro && numeroNoEncontrado && (
          <div className="formulario" style={{ marginTop: 20, borderTop: '1px solid #e5e7eb', paddingTop: 16 }}>
            <h3 style={{ margin: 0, color: '#1f2937', textAlign: 'left' }}>Registro de nuevo empleado</h3>
            <p className="evento-nota" style={{ textAlign: 'left' }}>Complete sus datos para registrarse. Quedará INACTIVO y deberá solicitar su activación al administrador.</p>

            <label htmlFor="registroNumero">Número de empleado</label>
            <input id="registroNumero" type="text" value={numeroNoEncontrado} disabled />

            <label htmlFor="registroNombre">Nombre completo</label>
            <input id="registroNombre" type="text" placeholder="Nombre completo" value={formNombre} onChange={(e) => setFormNombre(e.target.value)} />

            <label htmlFor="registroSede">Sede</label>
            <input id="registroSede" type="text" placeholder="Sede" value={formSede} onChange={(e) => setFormSede(e.target.value)} />

            <label htmlFor="registroArea">Área</label>
            <input id="registroArea" type="text" placeholder="Área" value={formArea} onChange={(e) => setFormArea(e.target.value)} />

            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <button type="button" onClick={registrarEmpleado} disabled={registrando} style={{ flex: 1 }}>
                {registrando ? 'Registrando...' : 'Registrar y continuar'}
              </button>
              <button type="button" className="boton-secundario" onClick={() => setMostrarRegistro(false)} style={{ flex: 1 }}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Empleado inactivo -> mostrar datos y opción de solicitar activación */}
        {esInactivo && (
          <div className="datos-registro">
            <p><strong>Número:</strong> {empleado.numeroEmpleado}</p>
            <p><strong>Nombre:</strong> {empleado.nombre}</p>
            <p><strong>Sede:</strong> {empleado.sede}</p>
            <p><strong>Área:</strong> {empleado.area}</p>
            <p><strong>Estado:</strong> <span style={{ color: '#dc2626', fontWeight: 800 }}>INACTIVO</span></p>
            <p><strong>Fecha registro:</strong> {empleado.fechaRegistro}</p>
            <div className="accion-extra" style={{ marginTop: '14px' }}>
              <button
                type="button"
                className="boton-secundario"
                onClick={solicitarActivacion}
                disabled={solicitando || solicitudEnviada}
              >
                {solicitando
                  ? 'Enviando solicitud...'
                  : solicitudEnviada
                    ? 'Solicitud enviada'
                    : 'Solicitar activación'}
              </button>
              <p className="evento-nota">Solo el administrador puede activar empleados. Esta acción requiere validación en el panel administrativo.</p>
            </div>
          </div>
        )}

        {/* Datos del empleado ACTIVO (solo lectura) */}
        {empleado && empleado.estado === 'ACTIVO' && (
          <div className="datos-registro">
            <p><strong>Número:</strong> {empleado.numeroEmpleado}</p>
            <p><strong>Nombre:</strong> {empleado.nombre}</p>
            <p><strong>Sede:</strong> {empleado.sede}</p>
            <p><strong>Área:</strong> {empleado.area}</p>
            <p><strong>Estado:</strong> {empleado.estado}</p>
          </div>
        )}

        {/* Siguiente evento */}
        {empleado && empleado.estado === 'ACTIVO' && siguienteEvento && (
          <div className="evento-siguiente">
            {esJornadaCompletada ? (
              <p className="jornada-completada">¡Jornada completada!</p>
            ) : (
              <>
                <p className="evento-label">Siguiente evento:</p>
                <p className="evento-valor">{ETIQUETAS[siguienteEvento as TipoEvento]}</p>
                <p className="evento-fecha">Fecha servidor: {fechaServidor} — Hora: {horaServidor}</p>
                <p className="evento-nota">No puedes elegir otro evento. Secuencia: ENTRADA → SALIDA A COMIDA → REGRESO DE COMIDA → SALIDA</p>
              </>
            )}
          </div>
        )}

        {/* Fotografía obligatoria */}
        {empleado && empleado.estado === 'ACTIVO' && siguienteEvento && !esJornadaCompletada && (
          <div className="seccion-camara">
            <p className="camara-titulo">Fotografía obligatoria</p>
            {!fotoBase64 && !camaraActiva && (
              <button type="button" className="boton-secundario" onClick={iniciarCamara}>Abrir cámara</button>
            )}
            {camaraActiva && !fotoBase64 && (
              <div className="camara-contenedor">
                <video ref={videoRef} autoPlay playsInline muted onLoadedMetadata={() => setVideoListo(true)} onCanPlay={() => setVideoListo(true)} />
                {!videoListo && <p className="camara-aviso">Cargando cámara...</p>}
                <div className="camara-acciones">
                  <button type="button" onClick={capturarFoto} disabled={!videoListo} title={!videoListo ? 'Espera a que aparezca la imagen' : ''}>Tomar fotografía</button>
                  <button type="button" className="boton-secundario" onClick={detenerCamara}>Cancelar</button>
                </div>
              </div>
            )}
            {fotoBase64 && (
              <div className="foto-preview">
                <img src={fotoBase64} alt="Fotografía capturada" />
                <button type="button" className="boton-secundario" onClick={repetirFoto}>Volver a tomar</button>
              </div>
            )}
            <canvas ref={canvasRef} style={{ display: 'none' }} />
            {!fotoBase64 && <p className="camara-aviso">No se puede registrar la asistencia sin fotografía.</p>}
          </div>
        )}

        {/* Guardar asistencia */}
        {puedeGuardar && (
          <button type="button" className="boton-continuar" onClick={guardarAsistencia} disabled={guardando || !fotoBase64} title={!fotoBase64 ? 'No se puede registrar la asistencia sin fotografía.' : ''}>
            {guardando ? 'Guardando...' : `Guardar ${ETIQUETAS[siguienteEvento as TipoEvento]}`}
          </button>
        )}

        {empleado && esJornadaCompletada && (
          <p className="jornada-nota">El empleado no podrá registrar otro evento hoy.</p>
        )}

        <p style={{ marginTop: 16 }}>
          <Link to="/admin/login" style={{ color: '#2563eb', fontWeight: 600 }}>
            Acceso administrador
          </Link>
        </p>
      </div>
    </main>
  )
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<EmpleadoApp />} />
      <Route path="/admin/login" element={<AdminLogin />} />
      <Route path="/admin/panel" element={<AdminPanel />} />
    </Routes>
  )
}

export default App
