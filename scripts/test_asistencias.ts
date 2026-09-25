const BASE = 'http://localhost:3001'
const foto = 'data:image/jpeg;base64,' + 'A'.repeat(200) // cadena falsa: solo cumple la validación de longitud y prefijo data:image/

async function post(numero: string, fotoB64: string | null, tipo?: string) {
  const body: any = { numeroEmpleado: numero }
  if (fotoB64 !== null) body.fotoBase64 = fotoB64
  if (tipo) body.tipo = tipo
  const res = await fetch(`${BASE}/api/asistencias`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}
async function getHoy(numero: string) {
  const res = await fetch(`${BASE}/api/asistencias/hoy/${numero}`)
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
}

async function run() {
  console.log('=== Test 1: 99999 inactivo debe bloquear ===')
  let r = await post('99999', foto)
  console.log(`status ${r.status} ->`, r.json.mensaje)
  console.log(r.status === 403 && r.json.mensaje.includes('inactivo') ? 'PASS' : 'FAIL')

  console.log('\n=== Test 2: sin fotografía debe rechazar ===')
  r = await post('12345', '')
  console.log(`status ${r.status} ->`, r.json.mensaje)
  console.log(r.status === 400 && r.json.mensaje.includes('sin fotografía') ? 'PASS' : 'FAIL')

  console.log('\n=== Test 3: 12345 ENTRADA ok ===')
  r = await post('12345', foto)
  console.log(`status ${r.status} ->`, r.json)
  console.log(r.status === 201 && r.json.tipo === 'ENTRADA' ? 'PASS' : 'FAIL')
  // verificar que timestamp es reciente (servidor)
  if (r.json.timestamp) console.log('timestamp server:', r.json.timestamp)

  console.log('\n=== Test 4: GET hoy debe mostrar ENTRADA y siguiente SALIDA_A_COMIDA ===')
  let g = await getHoy('12345')
  console.log(`status ${g.status} ->`, g.json)
  console.log(g.json.siguiente === 'SALIDA_A_COMIDA' && g.json.eventos.includes('ENTRADA') ? 'PASS' : 'FAIL')

  console.log('\n=== Test 5: intentar fuera de orden (enviar SALIDA cuando toca SALIDA_A_COMIDA) debe rechazar ===')
  r = await post('12345', foto, 'SALIDA')
  console.log(`status ${r.status} ->`, r.json.mensaje)
  console.log(r.status === 400 && r.json.mensaje.includes('Siguiente evento esperado') ? 'PASS' : 'FAIL')

  console.log('\n=== Test 6: SALIDA_A_COMIDA ok (secuencia correcta) ===')
  r = await post('12345', foto)
  console.log(`status ${r.status} ->`, r.json.tipo)
  console.log(r.status === 201 && r.json.tipo === 'SALIDA_A_COMIDA' ? 'PASS' : 'FAIL')

  console.log('\n=== Test 7: REGRESO_DE_COMIDA ok ===')
  r = await post('12345', foto)
  console.log(`status ${r.status} ->`, r.json.tipo)
  console.log(r.status === 201 && r.json.tipo === 'REGRESO_DE_COMIDA' ? 'PASS' : 'FAIL')

  console.log('\n=== Test 8: SALIDA ok ===')
  r = await post('12345', foto)
  console.log(`status ${r.status} ->`, r.json.tipo)
  console.log(r.status === 201 && r.json.tipo === 'SALIDA' ? 'PASS' : 'FAIL')

  console.log('\n=== Test 9: 5to intento debe ser jornada completada (409) ===')
  r = await post('12345', foto)
  console.log(`status ${r.status} ->`, r.json.mensaje)
  console.log(r.status === 409 && r.json.mensaje.includes('Jornada completada') ? 'PASS' : 'FAIL')

  console.log('\n=== Test 10: GET hoy debe indicar JORNADA_COMPLETADA ===')
  g = await getHoy('12345')
  console.log(`status ${g.status} ->`, g.json.siguiente)
  console.log(g.json.siguiente === 'JORNADA_COMPLETADA' ? 'PASS' : 'FAIL')

  console.log('\n=== Test 11: el conteo de la API indica 4 eventos de hoy (la BD se verifica aparte por psql) ===')
  console.log(`eventos hoy: ${g.json.eventos?.length} ->`, g.json.eventos)
  console.log(g.json.eventos?.length === 4 ? 'PASS' : 'FAIL')

  console.log('\n=== Test 12: duplicado — intentar repetir mismo tipo (ya completada) sigue bloqueado ===')
  r = await post('12345', foto)
  console.log(`status ${r.status} ->`, r.json.mensaje)
  console.log(r.status === 409 ? 'PASS' : 'FAIL')
}

run().catch(console.error)
