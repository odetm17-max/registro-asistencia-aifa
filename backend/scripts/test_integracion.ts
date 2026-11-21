const BASE = 'http://localhost:3001'
const PROXY_BASE = 'http://localhost:5173'
const foto = 'data:image/jpeg;base64,' + 'A'.repeat(500) // cadena falsa: solo cumple la validación de longitud y prefijo data:image/

async function fetchJson(url: string, opts?: any) {
  const res = await fetch(url, opts)
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

async function run() {
  console.log('=== PRUEBA PROXY vite /api -> 3001 ===')
  let r = await fetchJson(`${PROXY_BASE}/api/empleados/12345`)
  console.log(`proxy 12345 status ${r.status} nombre=${r.json.nombre} sede=${r.json.sede} ->`, r.status===200 && r.json.sede==='Sede Central' ? 'PASS' : 'FAIL')

  console.log('\n=== Empleado activo 12345 flujo completo ===')
  // 1 consultar datos
  r = await fetchJson(`${BASE}/api/empleados/12345`)
  console.log(`1 consultar 12345 status ${r.status} estado=${r.json.estado} ->`, r.status===200 && r.json.estado==='ACTIVO' ? 'PASS' : 'FAIL')
  // 2 ver ENTRADA
  let g = await fetchJson(`${BASE}/api/asistencias/hoy/12345`)
  console.log(`2 GET hoy siguiente=${g.json.siguiente} ->`, g.json.siguiente==='ENTRADA' ? 'PASS' : 'FAIL')
  // 3 tomar foto simulada y registrar ENTRADA
  let p = await fetchJson(`${BASE}/api/asistencias`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ numeroEmpleado:'12345', fotoBase64: foto }) })
  console.log(`3 POST ENTRADA status ${p.status} tipo=${p.json.tipo} ->`, p.status===201 && p.json.tipo==='ENTRADA' ? 'PASS' : 'FAIL')
  // 5 consultar SALIDA_A_COMIDA
  g = await fetchJson(`${BASE}/api/asistencias/hoy/12345`)
  console.log(`5 siguiente=${g.json.siguiente} ->`, g.json.siguiente==='SALIDA_A_COMIDA' ? 'PASS' : 'FAIL')
  // 6 registrar salida a comida
  p = await fetchJson(`${BASE}/api/asistencias`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ numeroEmpleado:'12345', fotoBase64: foto }) })
  console.log(`6 POST SALIDA_A_COMIDA status ${p.status} ->`, p.status===201 && p.json.tipo==='SALIDA_A_COMIDA' ? 'PASS' : 'FAIL')
  // 7 REGRESO
  g = await fetchJson(`${BASE}/api/asistencias/hoy/12345`)
  console.log(`7 siguiente=${g.json.siguiente} ->`, g.json.siguiente==='REGRESO_DE_COMIDA' ? 'PASS' : 'FAIL')
  p = await fetchJson(`${BASE}/api/asistencias`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ numeroEmpleado:'12345', fotoBase64: foto }) })
  console.log(`8 POST REGRESO status ${p.status} ->`, p.status===201 && p.json.tipo==='REGRESO_DE_COMIDA' ? 'PASS' : 'FAIL')
  // 9 SALIDA
  g = await fetchJson(`${BASE}/api/asistencias/hoy/12345`)
  console.log(`9 siguiente=${g.json.siguiente} ->`, g.json.siguiente==='SALIDA' ? 'PASS' : 'FAIL')
  p = await fetchJson(`${BASE}/api/asistencias`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ numeroEmpleado:'12345', fotoBase64: foto }) })
  console.log(`10 POST SALIDA status ${p.status} ->`, p.status===201 && p.json.tipo==='SALIDA' ? 'PASS' : 'FAIL')
  // 11 jornada completada
  g = await fetchJson(`${BASE}/api/asistencias/hoy/12345`)
  console.log(`11 siguiente=${g.json.siguiente} ->`, g.json.siguiente==='JORNADA_COMPLETADA' ? 'PASS' : 'FAIL')
  p = await fetchJson(`${BASE}/api/asistencias`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ numeroEmpleado:'12345', fotoBase64: foto }) })
  console.log(`11b intento extra status ${p.status} mensaje=${p.json.mensaje} ->`, p.status===409 && p.json.mensaje.includes('Jornada completada') ? 'PASS' : 'FAIL')

  console.log('\n=== Empleado inactivo 99999 ===')
  r = await fetchJson(`${BASE}/api/empleados/99999`)
  console.log(`99999 estado=${r.json.estado} ->`, r.json.estado==='INACTIVO' ? 'PASS' : 'FAIL')
  p = await fetchJson(`${BASE}/api/asistencias`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ numeroEmpleado:'99999', fotoBase64: foto }) })
  console.log(`POST 99999 status ${p.status} mensaje=${p.json.mensaje} ->`, p.status===403 && p.json.mensaje.includes('inactivo') ? 'PASS' : 'FAIL')

  console.log('\n=== Empleado inexistente 00000 ===')
  r = await fetchJson(`${BASE}/api/empleados/00000`)
  console.log(`00000 status ${r.status} ->`, r.status===404 && r.json.mensaje.includes('no encontrado') ? 'PASS' : 'FAIL')

  console.log('\n=== Sin fotografía ===')
  // POST sin foto contra el empleado de prueba (12345)
  let pf = await fetch(`${BASE}/api/asistencias`, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ numeroEmpleado:'12345', fotoBase64: '' }) })
  let pj = await pf.json()
  console.log(`sin foto status ${pf.status} ->`, pf.status===400 && pj.mensaje.includes('sin fotografía') ? 'PASS' : `FAIL (${pj.mensaje})`)

  console.log('\n=== Persistencia DB ===')
  // La verificación de persistencia se hace por fuera con psql
}

run().catch(console.error)
