import { useState } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import './App.css'

export default function AdminLogin() {
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [cargando, setCargando] = useState(false)
  const navigate = useNavigate()

  const iniciarSesion = async () => {
    if (!usuario.trim() || !password.trim()) {
      setMensaje('Ingrese usuario y contraseña.')
      return
    }

    setCargando(true)
    setMensaje('')
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: usuario.trim(), password }),
      })
      const data = await res.json()
      if (!res.ok) {
        setMensaje(data.mensaje || 'Usuario o contraseña incorrectos.')
        return
      }
      localStorage.setItem('adminToken', data.token)
      localStorage.setItem('adminUsuario', data.usuario)
      navigate('/admin/panel')
    } catch {
      setMensaje('Error al conectar con el servidor.')
    } finally {
      setCargando(false)
    }
  }

  return (
    <main className="pantalla-inicio">
      <div className="tarjeta-asistencia">
        <h1>Acceso Administrador</h1>
        <p className="subtitulo">AIFA</p>

        <div className="formulario">
          <label htmlFor="usuario">Usuario</label>
          <input
            id="usuario"
            type="text"
            placeholder="Usuario"
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && iniciarSesion()}
          />

          <label htmlFor="password">Contraseña</label>
          <input
            id="password"
            type="password"
            placeholder="Contraseña"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && iniciarSesion()}
          />

          <button type="button" onClick={iniciarSesion} disabled={cargando}>
            {cargando ? 'Ingresando...' : 'Iniciar sesión'}
          </button>
        </div>

        {mensaje && <p className="mensaje-error">{mensaje}</p>}

        <p style={{ marginTop: 16 }}>
          <Link to="/" style={{ color: '#2563eb', fontWeight: 600 }}>
            ← Volver al registro de asistencia
          </Link>
        </p>
      </div>
    </main>
  )
}
