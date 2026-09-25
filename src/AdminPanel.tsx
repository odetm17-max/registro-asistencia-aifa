import { useEffect, useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import './App.css'

// El servidor ya devuelve fecha (YYYY-MM-DD) y hora (HH:MM:SS) en horario local de
// México, así que se muestran tal cual: convertir con new Date() aplicaría la zona
// horaria del navegador y movería el día/hora del registro.
function formatearFechaMostrada(fecha: string): string {
  const m = String(fecha || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return fecha || '—'
  return `${m[3]}/${m[2]}/${m[1]}`
}

// 'YYYY-MM-DD' del día de hoy en México (no el del navegador).
function hoyEnMexico(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date())
}

// 'YYYY-MM' del mes actual en México.
function mesEnMexico(): string {
  return hoyEnMexico().slice(0, 7)
}

type Empleado = {
  numeroEmpleado: string
  nombre: string
  sede: string
  area: string
  estado: 'ACTIVO' | 'INACTIVO'
  fechaRegistro: string
}

type SolicitudActivacion = {
  id: string
  estado: 'PENDIENTE' | 'ATENDIDA' | 'RECHAZADA'
  fechaSolicitud: string
  fechaAtencion: string | null
  numeroEmpleado: string
  nombre: string
  sede: string
  area: string
  estadoEmpleado: 'ACTIVO' | 'INACTIVO'
}

export default function AdminPanel() {
  const navigate = useNavigate()
  const [usuario, setUsuario] = useState('')
  const [verificando, setVerificando] = useState(true)
  const [vista, setVista] = useState<'menu' | 'empleados' | 'reportador' | 'solicitudes'>('menu')

  // Solicitudes de activación
  const [solicitudes, setSolicitudes] = useState<SolicitudActivacion[]>([])
  const [solicitudesCargando, setSolicitudesCargando] = useState(false)
  const [contadorSolicitudes, setContadorSolicitudes] = useState(0)

  // Gestión empleados
  const [empleados, setEmpleados] = useState<Empleado[]>([])
  const [q, setQ] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [tipoMensaje, setTipoMensaje] = useState<'error' | 'exito' | ''>('')
  const [cargando, setCargando] = useState(false)

  // Reportador
  const [filtFecha, setFiltFecha] = useState('')
  const [filtDesde, setFiltDesde] = useState('')
  const [filtHasta, setFiltHasta] = useState('')
  const [filtMes, setFiltMes] = useState('')
  const [filtQ, setFiltQ] = useState('')
  const [filtSede, setFiltSede] = useState('')
  const [filtArea, setFiltArea] = useState('')
  const [filtTipo, setFiltTipo] = useState('')
  const [reportData, setReportData] = useState<any[]>([])
  const [reportTotal, setReportTotal] = useState(0)
  const [reportPage, setReportPage] = useState(1)
  const reportLimit = 20
  const [reportTotalPages, setReportTotalPages] = useState(0)
  const [reportCargando, setReportCargando] = useState(false)
  const [fotoModal, setFotoModal] = useState<{ id: string; data: string } | null>(null)
  const [editTipoId, setEditTipoId] = useState<string | null>(null)
  const [editTipoVal, setEditTipoVal] = useState('')

  const [formNumero, setFormNumero] = useState('')
  const [formNombre, setFormNombre] = useState('')
  const [formSede, setFormSede] = useState('')
  const [formArea, setFormArea] = useState('')
  const [formEstado, setFormEstado] = useState<'ACTIVO' | 'INACTIVO'>('ACTIVO')
  const [editando, setEditando] = useState<string | null>(null)

  const [archivo, setArchivo] = useState<File | null>(null)
  const [importando, setImportando] = useState(false)
  const [resultadoImport, setResultadoImport] = useState<{
    total: number
    creados: number
    actualizados: number
    errores: { fila: number; numero: string; motivo: string }[]
    erroresCount: number
    importacionId?: string | null
  } | null>(null)
  const [deshaciendo, setDeshaciendo] = useState(false)

  const getHeaders = () => {
    const token = localStorage.getItem('adminToken') || ''
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    }
  }

  useEffect(() => {
    const token = localStorage.getItem('adminToken')
    if (!token) {
      navigate('/admin/login', { replace: true })
      return
    }
    fetch('/api/admin/me', {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error()
        return res.json()
      })
      .then((data) => {
        setUsuario(data.admin.usuario)
        setVerificando(false)
      })
      .catch(() => {
        localStorage.removeItem('adminToken')
        localStorage.removeItem('adminUsuario')
        navigate('/admin/login', { replace: true })
      })
  }, [navigate])

  const cargarEmpleados = async (query = q) => {
    setCargando(true)
    setMensaje('')
    try {
      const url = query ? `/api/empleados?q=${encodeURIComponent(query)}` : '/api/empleados'
      const res = await fetch(url, { headers: getHeaders() })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje || 'Error al listar')
      setEmpleados(data)
    } catch (e: any) {
      setMensaje(e.message || 'Error al cargar empleados')
      setTipoMensaje('error')
    } finally {
      setCargando(false)
    }
  }

  useEffect(() => {
    if (vista === 'empleados' && !verificando) {
      cargarEmpleados('')
    }
  }, [vista, verificando])

  const cargarSolicitudes = async () => {
    setSolicitudesCargando(true)
    setMensaje('')
    setTipoMensaje('')
    try {
      const res = await fetch('/api/solicitudes-activacion', { headers: getHeaders() })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje || 'Error al listar solicitudes')
      setSolicitudes(data)
      setContadorSolicitudes(data.length)
    } catch (e: any) {
      setMensaje(e.message || 'Error al cargar solicitudes')
      setTipoMensaje('error')
    } finally {
      setSolicitudesCargando(false)
    }
  }

  // Contador de pendientes visible en el menú
  useEffect(() => {
    if (!verificando) {
      fetch('/api/solicitudes-activacion', { headers: getHeaders() })
        .then((res) => (res.ok ? res.json() : []))
        .then((data) => setContadorSolicitudes(Array.isArray(data) ? data.length : 0))
        .catch(() => {})
    }
  }, [verificando])

  useEffect(() => {
    if (vista === 'solicitudes' && !verificando) {
      cargarSolicitudes()
    }
  }, [vista, verificando])

  const activarSolicitud = async (id: string) => {
    try {
      const res = await fetch(`/api/solicitudes-activacion/${encodeURIComponent(id)}/activar`, {
        method: 'PATCH',
        headers: getHeaders(),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje || 'Error al activar')
      setMensaje(`Empleado ${data.empleado.numeroEmpleado} activado correctamente.`)
      setTipoMensaje('exito')
      await cargarSolicitudes()
    } catch (e: any) {
      setMensaje(e.message || 'Error al activar el empleado')
      setTipoMensaje('error')
    }
  }

  const cerrarSolicitud = async (id: string) => {
    try {
      const res = await fetch(`/api/solicitudes-activacion/${encodeURIComponent(id)}/cerrar`, {
        method: 'PATCH',
        headers: getHeaders(),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje || 'Error al cerrar la solicitud')
      setMensaje('Solicitud cerrada.')
      setTipoMensaje('exito')
      await cargarSolicitudes()
    } catch (e: any) {
      setMensaje(e.message || 'Error al cerrar la solicitud')
      setTipoMensaje('error')
    }
  }

  const limpiarForm = () => {
    setFormNumero('')
    setFormNombre('')
    setFormSede('')
    setFormArea('')
    setFormEstado('ACTIVO')
    setEditando(null)
  }

  const iniciarEdicion = (emp: Empleado) => {
    setEditando(emp.numeroEmpleado)
    setFormNumero(emp.numeroEmpleado)
    setFormNombre(emp.nombre)
    setFormSede(emp.sede)
    setFormArea(emp.area)
    setFormEstado(emp.estado)
  }

  const guardarEmpleado = async () => {
    if (!formNumero.trim() || !formNombre.trim() || !formSede.trim() || !formArea.trim()) {
      setMensaje('Número, nombre, sede y área son requeridos.')
      setTipoMensaje('error')
      return
    }

    try {
      if (editando) {
        const res = await fetch(`/api/empleados/${encodeURIComponent(editando)}`, {
          method: 'PUT',
          headers: getHeaders(),
          body: JSON.stringify({
            nombre: formNombre.trim(),
            sede: formSede.trim(),
            area: formArea.trim(),
            estado: formEstado,
          }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.mensaje)
        setMensaje('Empleado actualizado correctamente.')
        setTipoMensaje('exito')
      } else {
        const res = await fetch('/api/empleados', {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({
            numeroEmpleado: formNumero.trim(),
            nombre: formNombre.trim(),
            sede: formSede.trim(),
            area: formArea.trim(),
            estado: formEstado,
          }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.mensaje)
        setMensaje('Empleado registrado correctamente.')
        setTipoMensaje('exito')
      }
      limpiarForm()
      cargarEmpleados(q)
    } catch (e: any) {
      setMensaje(e.message || 'Error al guardar empleado')
      setTipoMensaje('error')
    }
  }

  const toggleEstado = async (emp: Empleado) => {
    const nuevo = emp.estado === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO'
    try {
      const res = await fetch(`/api/empleados/${encodeURIComponent(emp.numeroEmpleado)}/estado`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ estado: nuevo }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje)
      setMensaje(`Empleado ${emp.numeroEmpleado} ahora ${nuevo}`)
      setTipoMensaje('exito')
      cargarEmpleados(q)
    } catch (e: any) {
      setMensaje(e.message || 'Error al cambiar estado')
      setTipoMensaje('error')
    }
  }

  const handleImport = async () => {
    if (!archivo) {
      setMensaje('Seleccione un archivo Excel.')
      setTipoMensaje('error')
      return
    }
    setImportando(true)
    setMensaje('')
    setResultadoImport(null)
    try {
      const formData = new FormData()
      formData.append('file', archivo)
      const token = localStorage.getItem('adminToken') || ''
      const res = await fetch('/api/empleados/importar', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje || 'Error al importar')
      setResultadoImport(data)
      setMensaje(`Importación: ${data.creados} creados, ${data.actualizados} actualizados, ${data.erroresCount} errores de ${data.total} filas.`)
      setTipoMensaje(data.erroresCount > 0 ? 'error' : 'exito')
      cargarEmpleados(q)
    } catch (e: any) {
      setMensaje(e.message || 'Error al importar')
      setTipoMensaje('error')
    } finally {
      setImportando(false)
    }
  }

  const handleDeshacer = async () => {
    if (!confirm('¿Está seguro de que desea deshacer la última importación? Se revertirán los cambios realizados por esa importación.')) return
    setDeshaciendo(true)
    setMensaje('')
    try {
      const token = localStorage.getItem('adminToken') || ''
      const res = await fetch('/api/empleados/importar/deshacer', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje || 'Error al deshacer')
      setMensaje(`${data.mensaje} Revertidos: ${data.revertidos}. ${data.noRevertidos?.length ? 'No revertidos: ' + data.noRevertidos.map((r: any) => r.numero + ' (' + r.motivo + ')').join(', ') : ''}`)
      setTipoMensaje(data.noRevertidos?.length ? 'error' : 'exito')
      setResultadoImport(null)
      setArchivo(null)
      cargarEmpleados(q)
    } catch (e: any) {
      setMensaje(e.message || 'Error al deshacer')
      setTipoMensaje('error')
    } finally {
      setDeshaciendo(false)
    }
  }

  const cargarReportador = async (page = 1) => {
    setReportCargando(true)
    setMensaje('')
    try {
      const params = new URLSearchParams()
      if (filtFecha) params.set('fecha', filtFecha)
      if (filtDesde) params.set('desde', filtDesde)
      if (filtHasta) params.set('hasta', filtHasta)
      if (filtMes) params.set('mes', filtMes)
      if (filtQ) params.set('q', filtQ)
      if (filtSede) params.set('sede', filtSede)
      if (filtArea) params.set('area', filtArea)
      if (filtTipo) params.set('tipo', filtTipo)
      params.set('page', String(page))
      params.set('limit', String(reportLimit))
      const token = localStorage.getItem('adminToken') || ''
      const res = await fetch(`/api/asistencias?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje || 'Error')
      setReportData(data.data)
      setReportTotal(data.total)
      setReportTotalPages(data.totalPages)
      setReportPage(data.page)
    } catch (e: any) {
      setMensaje(e.message || 'Error al cargar reportador')
      setTipoMensaje('error')
    } finally {
      setReportCargando(false)
    }
  }

  useEffect(() => {
    if (vista === 'reportador' && !verificando) {
      cargarReportador(1)
    }
  }, [vista, verificando])

  const verFotografia = async (id: string) => {
    try {
      const token = localStorage.getItem('adminToken') || ''
      const res = await fetch(`/api/asistencias/${id}/fotografia`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje)
      setFotoModal({ id, data: data.data })
    } catch (e: any) {
      setMensaje(e.message || 'No se pudo cargar fotografía')
      setTipoMensaje('error')
    }
  }

  const corregirAsistencia = async (id: string) => {
    if (!editTipoVal) return
    try {
      const token = localStorage.getItem('adminToken') || ''
      const res = await fetch(`/api/asistencias/${id}`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo: editTipoVal }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje)
      setMensaje(data.mensaje)
      setTipoMensaje('exito')
      setEditTipoId(null)
      cargarReportador(reportPage)
    } catch (e: any) {
      setMensaje(e.message || 'Error al corregir')
      setTipoMensaje('error')
    }
  }

  const eliminarAsistencia = async (id: string) => {
    if (!confirm('¿Eliminar asistencia? Se eliminará también su fotografía. Si deja hueco en la secuencia, se rechazará.')) return
    try {
      const token = localStorage.getItem('adminToken') || ''
      const res = await fetch(`/api/asistencias/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.mensaje)
      setMensaje(data.mensaje)
      setTipoMensaje('exito')
      cargarReportador(reportPage)
    } catch (e: any) {
      setMensaje(e.message || 'Error al eliminar')
      setTipoMensaje('error')
    }
  }

  const descargarExcel = async (params: URLSearchParams, nombreSugerido: string) => {
    try {
      const token = localStorage.getItem('adminToken') || ''
      // Añadir filtros de búsqueda actuales si existen
      if (filtQ) params.set('q', filtQ)
      if (filtSede) params.set('sede', filtSede)
      if (filtArea) params.set('area', filtArea)
      if (filtTipo) params.set('tipo', filtTipo)
      const res = await fetch(`/api/asistencias/exportar?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.mensaje || 'Error al exportar')
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      const cd = res.headers.get('Content-Disposition') || ''
      const match = cd.match(/filename="([^"]+)"/)
      a.download = match ? match[1] : nombreSugerido
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setMensaje('Excel exportado correctamente.')
      setTipoMensaje('exito')
    } catch (e: any) {
      setMensaje(e.message || 'Error al exportar')
      setTipoMensaje('error')
    }
  }

  const exportarDia = () => {
    const f = filtFecha || hoyEnMexico()
    const params = new URLSearchParams({ fecha: f })
    descargarExcel(params, `Asistencias_${f}.xlsx`)
  }

  const exportarPeriodo = () => {
    if (!filtDesde || !filtHasta) {
      setMensaje('Seleccione "Desde" y "Hasta" para exportar periodo.')
      setTipoMensaje('error')
      return
    }
    const params = new URLSearchParams({ desde: filtDesde, hasta: filtHasta })
    descargarExcel(params, `Asistencias_${filtDesde}_a_${filtHasta}.xlsx`)
  }

  const exportarMes = () => {
    const mes = filtMes || mesEnMexico()
    const params = new URLSearchParams({ mes })
    descargarExcel(params, `Asistencias_${mes}.xlsx`)
  }

  const cerrarSesion = () => {
    localStorage.removeItem('adminToken')
    localStorage.removeItem('adminUsuario')
    navigate('/admin/login')
  }

  if (verificando) {
    return (
      <main className="pantalla-inicio">
        <div className="tarjeta-asistencia">
          <p>Verificando sesión...</p>
        </div>
      </main>
    )
  }

  if (vista === 'solicitudes') {
    return (
      <main className="pantalla-inicio">
        <div className="tarjeta-asistencia" style={{ maxWidth: 800 }}>
          <h1>Solicitudes de activación</h1>
          <p className="subtitulo">Administrador: {usuario}</p>

          <button type="button" className="boton-secundario" onClick={() => setVista('menu')} style={{ marginBottom: 16 }}>
            ← Volver al panel
          </button>

          {mensaje && <p className={tipoMensaje === 'error' ? 'mensaje-error' : 'mensaje-exito'}>{mensaje}</p>}

          <div style={{ marginTop: 20, maxHeight: 400, overflowY: 'auto', border: '1px solid #e5e7eb', borderRadius: 8 }}>
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead style={{ background: '#f3f4f6', position: 'sticky', top: 0 }}>
                <tr>
                  <th style={{ padding: 8, textAlign: 'left' }}>Fecha de solicitud</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Número</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Nombre</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Sede</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Área</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Estado</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {solicitudesCargando ? (
                  <tr><td colSpan={7} style={{ padding: 12, textAlign: 'center' }}>Cargando...</td></tr>
                ) : solicitudes.length === 0 ? (
                  <tr><td colSpan={7} style={{ padding: 12, textAlign: 'center' }}>No hay solicitudes pendientes</td></tr>
                ) : (
                  solicitudes.map((s) => (
                    <tr key={s.id} style={{ borderTop: '1px solid #e5e7eb' }}>
                      <td style={{ padding: 8 }}>{new Date(s.fechaSolicitud).toLocaleString('es-MX')}</td>
                      <td style={{ padding: 8 }}>{s.numeroEmpleado}</td>
                      <td style={{ padding: 8 }}>{s.nombre}</td>
                      <td style={{ padding: 8 }}>{s.sede}</td>
                      <td style={{ padding: 8 }}>{s.area}</td>
                      <td style={{ padding: 8 }}><span style={{ color: '#d97706', fontWeight: 700 }}>{s.estado}</span></td>
                      <td style={{ padding: 8, display: 'flex', gap: 6 }}>
                        <button type="button" className="boton-secundario" style={{ padding: '6px 8px', fontSize: 12 }} onClick={() => activarSolicitud(s.id)}>Activar empleado</button>
                        <button type="button" className="boton-secundario" style={{ padding: '6px 8px', fontSize: 12 }} onClick={() => cerrarSolicitud(s.id)}>Cerrar solicitud</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    )
  }

  if (vista === 'empleados') {
    return (
      <main className="pantalla-inicio">
        <div className="tarjeta-asistencia" style={{ maxWidth: 700 }}>
          <h1>Gestión de empleados</h1>
          <p className="subtitulo">Administrador: {usuario}</p>

          <button type="button" className="boton-secundario" onClick={() => setVista('menu')} style={{ marginBottom: 16 }}>
            ← Volver al panel
          </button>

          {mensaje && <p className={tipoMensaje === 'error' ? 'mensaje-error' : 'mensaje-exito'}>{mensaje}</p>}

          <div className="formulario">
            <label>Búsqueda por número o nombre</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="text" placeholder="Buscar..." value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && cargarEmpleados()} style={{ flex: 1 }} />
              <button type="button" onClick={() => cargarEmpleados()}>Buscar</button>
            </div>
          </div>

          <div style={{ marginTop: 20, maxHeight: 300, overflowY: 'auto', border: '1px solid #e5e7eb', borderRadius: 8 }}>
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead style={{ background: '#f3f4f6', position: 'sticky', top: 0 }}>
                <tr>
                  <th style={{ padding: 8, textAlign: 'left' }}>Número</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Nombre</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Sede</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Área</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Estado</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {cargando ? (
                  <tr><td colSpan={6} style={{ padding: 12, textAlign: 'center' }}>Cargando...</td></tr>
                ) : empleados.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: 12, textAlign: 'center' }}>Sin empleados</td></tr>
                ) : (
                  empleados.map((emp) => (
                    <tr key={emp.numeroEmpleado} style={{ borderTop: '1px solid #e5e7eb' }}>
                      <td style={{ padding: 8 }}>{emp.numeroEmpleado}</td>
                      <td style={{ padding: 8 }}>{emp.nombre}</td>
                      <td style={{ padding: 8 }}>{emp.sede}</td>
                      <td style={{ padding: 8 }}>{emp.area}</td>
                      <td style={{ padding: 8 }}><span style={{ color: emp.estado === 'ACTIVO' ? '#16a34a' : '#dc2626', fontWeight: 700 }}>{emp.estado}</span></td>
                      <td style={{ padding: 8, display: 'flex', gap: 6 }}>
                        <button type="button" className="boton-secundario" style={{ padding: '6px 8px', fontSize: 12 }} onClick={() => iniciarEdicion(emp)}>Editar</button>
                        <button type="button" className="boton-secundario" style={{ padding: '6px 8px', fontSize: 12 }} onClick={() => toggleEstado(emp)}>{emp.estado === 'ACTIVO' ? 'Desactivar' : 'Activar'}</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div style={{ marginTop: 20, border: '1px solid #bfdbfe', borderRadius: 8, padding: 16, background: '#eff6ff' }}>
            <h3 style={{ margin: '0 0 8px', textAlign: 'left', fontSize: 16 }}>Importar desde Excel</h3>
            <p className="evento-nota" style={{ textAlign: 'left', marginBottom: 8 }}>Columnas obligatorias: Número de empleado | Nombre completo | Sede | Área. Estado es opcional; si no se incluye, los nuevos empleados se registran como ACTIVO y los existentes conservan su estado.</p>
            <input type="file" accept=".xlsx,.xls" onChange={(e) => { setArchivo(e.target.files?.[0] || null); setResultadoImport(null) }} />
            {archivo && <p style={{ fontSize: 12, margin: '8px 0' }}>Archivo: <strong>{archivo.name}</strong> ({Math.round(archivo.size / 1024)} KB)</p>}
            <button type="button" onClick={handleImport} disabled={!archivo || importando} style={{ width: '100%', marginTop: 8, padding: 12, background: importando ? '#9ca3af' : '#2563eb', color: 'white', border: 'none', borderRadius: 8, fontWeight: 600, cursor: importando ? 'not-allowed' : 'pointer' }}>
              {importando ? 'Importando...' : 'Importar empleados'}
            </button>
            {resultadoImport && (
              <div style={{ marginTop: 12, fontSize: 13, textAlign: 'left', background: 'white', padding: 12, borderRadius: 8 }}>
                <p><strong>Total:</strong> {resultadoImport.total} | <strong style={{ color: '#16a34a' }}>Creados: {resultadoImport.creados}</strong> | <strong style={{ color: '#2563eb' }}>Actualizados: {resultadoImport.actualizados}</strong> | <strong style={{ color: '#dc2626' }}>Errores: {resultadoImport.erroresCount}</strong></p>
                {resultadoImport.errores.length > 0 && (
                  <div style={{ marginTop: 8, maxHeight: 120, overflowY: 'auto', border: '1px solid #fecaca', borderRadius: 6, padding: 8, background: '#fef2f2' }}>
                    {resultadoImport.errores.map((err, idx) => (
                      <p key={idx} style={{ margin: '4px 0', fontSize: 12 }}>Fila {err.fila} — {err.numero || '(sin número)'}: {err.motivo}</p>
                    ))}
                  </div>
                )}
                {(resultadoImport.creados > 0 || resultadoImport.actualizados > 0) && resultadoImport.importacionId && (
                  <button type="button" onClick={handleDeshacer} disabled={deshaciendo} style={{ width: '100%', marginTop: 12, padding: 10, background: deshaciendo ? '#9ca3af' : '#dc2626', color: 'white', border: 'none', borderRadius: 8, fontWeight: 600, cursor: deshaciendo ? 'not-allowed' : 'pointer' }}>
                    {deshaciendo ? 'Deshaciendo...' : '↩️ Deshacer última importación'}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="formulario" style={{ marginTop: 20, borderTop: '1px solid #e5e7eb', paddingTop: 16 }}>
            <h3 style={{ margin: 0, textAlign: 'left' }}>{editando ? `Editar ${editando}` : 'Registrar empleado'}</h3>
            <label htmlFor="formNumero">Número de empleado</label>
            <input id="formNumero" type="text" placeholder="Ej. 10001" value={formNumero} onChange={(e) => setFormNumero(e.target.value)} disabled={!!editando} />
            <label htmlFor="formNombre">Nombre completo</label>
            <input id="formNombre" type="text" value={formNombre} onChange={(e) => setFormNombre(e.target.value)} />
            <label htmlFor="formSede">Sede</label>
            <input id="formSede" type="text" value={formSede} onChange={(e) => setFormSede(e.target.value)} />
            <label htmlFor="formArea">Área</label>
            <input id="formArea" type="text" value={formArea} onChange={(e) => setFormArea(e.target.value)} />
            <label htmlFor="formEstado">Estado</label>
            <select id="formEstado" value={formEstado} onChange={(e) => setFormEstado(e.target.value as any)} style={{ padding: 14, border: '1px solid #d1d5db', borderRadius: 8 }}>
              <option value="ACTIVO">ACTIVO</option>
              <option value="INACTIVO">INACTIVO</option>
            </select>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={guardarEmpleado} style={{ flex: 1 }}>{editando ? 'Actualizar' : 'Registrar'}</button>
              {editando && <button type="button" className="boton-secundario" onClick={limpiarForm} style={{ flex: 1 }}>Cancelar</button>}
            </div>
          </div>
        </div>
      </main>
    )
  }

  if (vista === 'reportador') {
    return (
      <main className="pantalla-inicio">
        <div className="tarjeta-asistencia" style={{ maxWidth: 900 }}>
          <h1>Reportador de asistencia</h1>
          <p className="subtitulo">Administrador: {usuario}</p>
          <button type="button" className="boton-secundario" onClick={() => setVista('menu')} style={{ marginBottom: 16 }}>← Volver al panel</button>
          {mensaje && <p className={tipoMensaje === 'error' ? 'mensaje-error' : 'mensaje-exito'}>{mensaje}</p>}

          <div className="formulario" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label>Fecha exacta</label>
              <input type="date" value={filtFecha} onChange={(e) => setFiltFecha(e.target.value)} />
            </div>
            <div>
              <label>Mes (YYYY-MM)</label>
              <input type="month" value={filtMes} onChange={(e) => setFiltMes(e.target.value)} />
            </div>
            <div>
              <label>Desde</label>
              <input type="date" value={filtDesde} onChange={(e) => setFiltDesde(e.target.value)} />
            </div>
            <div>
              <label>Hasta</label>
              <input type="date" value={filtHasta} onChange={(e) => setFiltHasta(e.target.value)} />
            </div>
            <div>
              <label>Buscar (número o nombre)</label>
              <input type="text" placeholder="12345 o Juan" value={filtQ} onChange={(e) => setFiltQ(e.target.value)} />
            </div>
            <div>
              <label>Sede</label>
              <input type="text" placeholder="Sede" value={filtSede} onChange={(e) => setFiltSede(e.target.value)} />
            </div>
            <div>
              <label>Área</label>
              <input type="text" placeholder="Área" value={filtArea} onChange={(e) => setFiltArea(e.target.value)} />
            </div>
            <div>
              <label>Tipo</label>
              <select value={filtTipo} onChange={(e) => setFiltTipo(e.target.value)} style={{ padding: 14, border: '1px solid #d1d5db', borderRadius: 8 }}>
                <option value="">Todos</option>
                <option value="ENTRADA">ENTRADA</option>
                <option value="SALIDA_A_COMIDA">SALIDA_A_COMIDA</option>
                <option value="REGRESO_DE_COMIDA">REGRESO_DE_COMIDA</option>
                <option value="SALIDA">SALIDA</option>
              </select>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" onClick={() => cargarReportador(1)} style={{ flex: 1 }}>Buscar</button>
            <button type="button" className="boton-secundario" style={{ flex: 1 }} onClick={() => { setFiltFecha(''); setFiltDesde(''); setFiltHasta(''); setFiltMes(''); setFiltQ(''); setFiltSede(''); setFiltArea(''); setFiltTipo(''); cargarReportador(1)}}>Limpiar</button>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" className="boton-secundario" style={{ flex: 1, background: '#16a34a', color: 'white', border: 'none' }} onClick={exportarDia}>Exportar día</button>
            <button type="button" className="boton-secundario" style={{ flex: 1, background: '#2563eb', color: 'white', border: 'none' }} onClick={exportarPeriodo}>Exportar periodo</button>
            <button type="button" className="boton-secundario" style={{ flex: 1, background: '#7c3aed', color: 'white', border: 'none' }} onClick={exportarMes}>Exportar mes</button>
          </div>

          <p style={{ fontSize: 13, marginTop: 12, textAlign: 'left' }}>Total: {reportTotal} | Página {reportPage} de {reportTotalPages || 1}</p>

          <div style={{ marginTop: 12, maxHeight: 380, overflowY: 'auto', border: '1px solid #e5e7eb', borderRadius: 8 }}>
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead style={{ background: '#f3f4f6', position: 'sticky', top: 0 }}>
                <tr>
                  <th style={{ padding: 8, textAlign: 'left' }}>Fecha</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Hora</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Número</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Nombre</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Sede</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Área</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Tipo</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Foto</th>
                  <th style={{ padding: 8, textAlign: 'left' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {reportCargando ? (
                  <tr><td colSpan={9} style={{ padding: 12, textAlign: 'center' }}>Cargando...</td></tr>
                ) : reportData.length === 0 ? (
                  <tr><td colSpan={9} style={{ padding: 12, textAlign: 'center' }}>Sin registros</td></tr>
                ) : (
                  reportData.map((r: any) => (
                    <tr key={r.id} style={{ borderTop: '1px solid #e5e7eb' }}>
                      <td style={{ padding: 8 }}>{formatearFechaMostrada(r.fecha)}</td>
                      <td style={{ padding: 8 }}>{r.hora}</td>
                      <td style={{ padding: 8 }}>{r.numeroEmpleado}</td>
                      <td style={{ padding: 8 }}>{r.nombre}</td>
                      <td style={{ padding: 8 }}>{r.sede}</td>
                      <td style={{ padding: 8 }}>{r.area}</td>
                      <td style={{ padding: 8 }}>{r.tipo}</td>
                      <td style={{ padding: 8 }}>{r.tieneFotografia ? <button type="button" className="boton-secundario" style={{ padding: '4px 6px', fontSize: 11 }} onClick={() => verFotografia(r.id)}>Ver foto</button> : '—'}</td>
                      <td style={{ padding: 8 }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {editTipoId === r.id ? (
                            <>
                              <select value={editTipoVal} onChange={(e) => setEditTipoVal(e.target.value)} style={{ padding: 6, fontSize: 11 }}>
                                <option value="ENTRADA">ENTRADA</option>
                                <option value="SALIDA_A_COMIDA">SALIDA_A_COMIDA</option>
                                <option value="REGRESO_DE_COMIDA">REGRESO_DE_COMIDA</option>
                                <option value="SALIDA">SALIDA</option>
                              </select>
                              <button type="button" className="boton-secundario" style={{ padding: '4px 6px', fontSize: 11 }} onClick={() => corregirAsistencia(r.id)}>Guardar</button>
                              <button type="button" className="boton-secundario" style={{ padding: '4px 6px', fontSize: 11 }} onClick={() => setEditTipoId(null)}>Cancelar</button>
                            </>
                          ) : (
                            <button type="button" className="boton-secundario" style={{ padding: '4px 6px', fontSize: 11 }} onClick={() => { setEditTipoId(r.id); setEditTipoVal(r.tipo) }}>Corregir</button>
                          )}
                          <button type="button" className="boton-secundario" style={{ padding: '4px 6px', fontSize: 11 }} onClick={() => eliminarAsistencia(r.id)}>Eliminar</button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" className="boton-secundario" disabled={reportPage <= 1} onClick={() => cargarReportador(reportPage - 1)}>Anterior</button>
            <button type="button" className="boton-secundario" disabled={reportPage >= reportTotalPages} onClick={() => cargarReportador(reportPage + 1)}>Siguiente</button>
          </div>

          {fotoModal && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }} onClick={() => setFotoModal(null)}>
              <div style={{ background: 'white', padding: 16, borderRadius: 8, maxWidth: '90%', maxHeight: '90%', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
                <img src={fotoModal.data} alt="Fotografía" style={{ maxWidth: '100%', maxHeight: '60vh', borderRadius: 8 }} />
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button type="button" className="boton-secundario" onClick={() => setFotoModal(null)}>Cerrar</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    )
  }

  return (
    <main className="pantalla-inicio">
      <div className="tarjeta-asistencia">
        <h1>Panel de administración</h1>
        <p className="subtitulo">Bienvenido, {usuario}</p>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, textAlign: 'left' }}>
          <button type="button" className="boton-secundario" onClick={() => setVista('empleados')}>
            Gestión de empleados
          </button>
          <button type="button" className="boton-secundario" onClick={() => setVista('reportador')}>
            Reportador de asistencia
          </button>
          <button type="button" className="boton-secundario" onClick={() => setVista('solicitudes')}>
            Solicitudes de activación
            {contadorSolicitudes > 0 && (
              <span style={{ display: 'inline-block', marginLeft: 8, background: '#dc2626', color: 'white', borderRadius: 10, padding: '0 7px', fontSize: 12, fontWeight: 700 }}>
                {contadorSolicitudes}
              </span>
            )}
          </button>
        </div>

        <button
          type="button"
          className="boton-continuar"
          style={{ marginTop: 20, background: '#dc2626' }}
          onClick={cerrarSesion}
        >
          Cerrar sesión
        </button>

        <p style={{ marginTop: 16 }}>
          <Link to="/" style={{ color: '#2563eb', fontWeight: 600 }}>
            ← Volver al registro
          </Link>
        </p>
      </div>
    </main>
  )
}
