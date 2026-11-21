const BASE = 'http://localhost:3001'

async function test() {
  // Login
  const loginRes = await fetch(`${BASE}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario: 'admin', password: 'admin123' }),
  })
  const loginData = await loginRes.json()
  const token = loginData.token
  console.log('login ok')

  // Get reportador data
  const reportRes = await fetch(`${BASE}/api/asistencias?limit=5`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const reportData = await reportRes.json()
  console.log('report total', reportData.total, 'first', reportData.data[0])

  const firstId = reportData.data[0]?.id
  if (!firstId) {
    console.log('no data')
    return
  }

  // Simulate verFotografia as in AdminPanel
  const fotoRes = await fetch(`${BASE}/api/asistencias/${firstId}/fotografia`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  console.log('foto status', fotoRes.status, 'ct', fotoRes.headers.get('content-type'))
  const fotoData = await fotoRes.json()
  console.log('foto json keys', Object.keys(fotoData), 'data length', fotoData.data?.length, 'prefix', fotoData.data?.substring(0, 30))
  
  // Simulate setting modal and rendering img
  const fotoModal = { id: firstId, data: fotoData.data }
  console.log('fotoModal set, data starts with', fotoModal.data.substring(0, 30))
  
  // Check if data is valid for img src
  const isValidDataUrl = fotoModal.data.startsWith('data:image/')
  console.log('isValidDataUrl', isValidDataUrl, 'PASS', isValidDataUrl ? 'PASS' : 'FAIL')
  
  // Resultado del data URL tal como lo usaría el <img> del panel
  console.log('Would img src be valid for browser?', isValidDataUrl ? 'YES' : 'NO')
}

test().catch(console.error)
