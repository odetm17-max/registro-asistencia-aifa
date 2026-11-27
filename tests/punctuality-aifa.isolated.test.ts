import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

class MemoryStorage {
  private store = new Map<string, string>();

  getItem(key: string): string | null {
    return this.store.has(key) ? this.store.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }

  removeItem(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }
}

(globalThis as any).localStorage = new MemoryStorage();

async function main(): Promise<void> {
  const root = pathToFileURL(
    'C:/Users/DELL/Downloads/registro-asistencia-aifa/frontend/src',
  ).href;
  const types = await import(`${root}/types/index.ts`);
  const api = await import(`${root}/services/apiClient.ts`);
  const storage = await import(`${root}/services/mockStorageService.ts`);

  // E: separadores repetidos/mixtos y valores canónicos intactos.
  assert.equal(types.normalizePunctualityStatus('SALIDA__ANTICIPADA'), 'SALIDA_ANTICIPADA');
  assert.equal(types.normalizePunctualityStatus('SALIDA_ ANTICIPADA'), 'SALIDA_ANTICIPADA');
  assert.equal(types.normalizePunctualityStatus('salida-anticipada'), 'SALIDA_ANTICIPADA');
  assert.equal(types.normalizePunctualityStatus('SALIDA ANTICIPADA'), 'SALIDA_ANTICIPADA');
  assert.equal(types.normalizePunctualityStatus('NO_APLICA'), 'NO_APLICA');

  // B: reconocimiento estricto frente a desconocido.
  assert.equal(types.hasRecognizedPunctualityStatus('NO_APLICA'), true);
  assert.equal(types.hasRecognizedPunctualityStatus('SALIDA ANTICIPADA'), true);
  assert.equal(types.parsePunctualityStatus('NUEVO_ESTATUS'), null);
  assert.equal(types.hasRecognizedPunctualityStatus('NUEVO_ESTATUS'), false);
  assert.equal(types.parsePunctualityStatus(''), null);
  assert.equal(types.parsePunctualityStatus(null), null);

  const backendBase = {
    id: 'asis-1',
    numeroEmpleado: '1001',
    nombre: 'Empleado Prueba',
    tipo: 'SALIDA',
    fecha: '2026-11-26',
    hora: '17:30:00',
    timestamp: '2026-11-26T17:30:00',
    sede: { id: 's-1', nombre: 'Sede Central' },
    area: null,
    fotografiaId: null,
  };

  const legitNoAplica = api.mapBackendAttendanceRecord({
    ...backendBase,
    estatusPuntualidad: 'NO_APLICA',
  });
  assert.equal(legitNoAplica.punctualityStatus, 'NO_APLICA');
  assert.equal(legitNoAplica.punctualityStatusRaw, undefined);

  const early = api.mapBackendAttendanceRecord({
    ...backendBase,
    estatusPuntualidad: 'SALIDA_ANTICIPADA',
  });
  assert.equal(early.punctualityStatus, 'SALIDA_ANTICIPADA');
  assert.equal(early.punctualityStatusRaw, undefined);

  const earlySpaced = api.mapBackendAttendanceRecord({
    ...backendBase,
    estatusPuntualidad: 'SALIDA ANTICIPADA',
  });
  assert.equal(earlySpaced.punctualityStatus, 'SALIDA_ANTICIPADA');

  const empty = api.mapBackendAttendanceRecord({
    ...backendBase,
    estatusPuntualidad: '',
  });
  assert.equal(empty.punctualityStatus, 'NO_APLICA');
  assert.equal(empty.punctualityStatusRaw, '');

  const nullish = api.mapBackendAttendanceRecord({
    ...backendBase,
    estatusPuntualidad: null,
  });
  assert.equal(nullish.punctualityStatusRaw, null);

  const unknown = api.mapBackendAttendanceRecord({
    ...backendBase,
    estatusPuntualidad: 'NUEVO_ESTATUS',
  });
  assert.equal(unknown.punctualityStatus, 'NO_APLICA');
  assert.equal(unknown.punctualityStatusRaw, 'NUEVO_ESTATUS');
  assert.equal(unknown.id, 'asis-1');
  assert.equal(unknown.employeeNumber, '1001');
  assert.equal(unknown.eventType, 'SALIDA');
  assert.equal(unknown.sede, 'Sede Central');
  assert.equal(unknown.area, null);
  assert.equal(unknown.photoUrl, '');

  const recordBase = {
    employeeNumber: '1001',
    employeeName: 'Empleado Prueba',
    date: '2026-11-26',
    timestamp: 1,
    sede: 'Sede Central',
    area: 'Almacén',
    fotografiaId: null,
    photoUrl: 'data:image/jpeg;base64,abc',
  };
  localStorage.setItem(
    'cargo_attendance_v1',
    JSON.stringify([
      { ...recordBase, id: 'r1', eventType: 'SALIDA', punctualityStatus: 'NO_APLICA', time: '17:30' },
      { ...recordBase, id: 'r2', eventType: 'SALIDA', punctualityStatus: 'SALIDA_ANTICIPADA', time: '17:30' },
      { ...recordBase, id: 'r3', eventType: 'SALIDA', punctualityStatus: 'SALIDA ANTICIPADA', time: '17:30' },
      {
        ...recordBase,
        id: 'r4',
        eventType: 'ENTRADA',
        punctualityStatus: 'NO_APLICA',
        punctualityStatusRaw: 'NUEVO_ESTATUS',
        time: '09:05',
      },
      {
        ...recordBase,
        id: 'r5',
        eventType: 'ENTRADA',
        punctualityStatus: 'NO_APLICA',
        punctualityStatusRaw: '',
        time: '09:05',
      },
      {
        ...recordBase,
        id: 'r6',
        eventType: 'ENTRADA',
        punctualityStatus: 'NO_APLICA',
        punctualityStatusRaw: null,
        time: '09:05',
      },
    ]),
  );

  const records = storage.getAttendanceRecords();
  const byId = new Map(records.map((r) => [r.id, r]));
  assert.equal(byId.get('r1')?.punctualityStatus, 'NO_APLICA');
  assert.equal(byId.get('r2')?.punctualityStatus, 'SALIDA_ANTICIPADA');
  assert.equal(byId.get('r3')?.punctualityStatus, 'SALIDA_ANTICIPADA');
  assert.equal(byId.get('r4')?.punctualityStatus, 'A_TIEMPO');
  assert.equal(byId.get('r5')?.punctualityStatus, 'A_TIEMPO');
  assert.equal(byId.get('r6')?.punctualityStatus, 'A_TIEMPO');
  assert.equal(byId.get('r4')?.punctualityStatusRaw, undefined);
  assert.equal(byId.get('r4')?.sede, 'Sede Central');
  assert.equal(byId.get('r4')?.photoUrl, 'data:image/jpeg;base64,abc');

  // A: catálogos nulos/objetos y filtros sin placeholders.
  const employee = api.mapBackendEmployee({
    numeroEmpleado: '1002',
    nombreCompleto: 'Empleado Segundo',
    sedeId: null,
    areaId: 'a-1',
    turnoId: null,
    sede: { id: 's-2', nombre: 'Sede Norte' },
    area: null,
    turno: { id: 't-1', nombre: 'Matutino' },
    estado: 'ACTIVO',
    fechaRegistro: '2026-01-01T00:00:00Z',
  });
  assert.equal(employee.sede, 'Sede Norte');
  assert.equal(employee.sedeId, 's-2');
  assert.equal(employee.area, '');
  assert.equal(employee.areaId, 'a-1');
  assert.equal(employee.turno, 'Matutino');
  assert.equal(employee.turnoId, 't-1');

  localStorage.setItem(
    'cargo_employees_v1',
    JSON.stringify([
      { ...employee, employeeNumber: '1002', fullName: 'Empleado Segundo', status: 'ACTIVO', area: '—' },
      { ...employee, employeeNumber: '1003', fullName: 'Otro', status: 'ACTIVO', sede: '', area: 'Almacén' },
    ]),
  );
  assert.deepEqual(storage.getSedes(), ['Sede Norte']);
  assert.deepEqual(storage.getAreas(), ['Almacén']);

  // C: cuatro etiquetas canónicas centralizadas.
  assert.deepEqual(types.PUNCTUALITY_LABELS, {
    A_TIEMPO: 'A tiempo',
    RETARDO: 'Retardo',
    SALIDA_ANTICIPADA: 'Salida anticipada',
    NO_APLICA: 'No aplica',
  });
  assert.equal(types.punctualityLabel('A_TIEMPO'), 'A tiempo');
  assert.equal(types.punctualityLabel('SALIDA_ANTICIPADA'), 'Salida anticipada');
  assert.notEqual(types.punctualityLabel('SALIDA_ANTICIPADA'), 'En horario');
  assert.equal(types.punctualityLabel('NO_APLICA'), 'No aplica');
  assert.equal(types.punctualityLabel('EN_HORARIO'), 'No aplica');
  assert.equal(types.punctualityLabel('NUEVO_ESTATUS'), 'No aplica');

  // D: minutos reales versus ausencia de datos (nunca 0 falso).
  assert.equal(types.punctualityLabel('RETARDO', 7), 'Retardo (+7 min)');
  assert.equal(types.punctualityLabel('RETARDO', 0), 'Retardo (+0 min)');
  assert.equal(
    types.punctualityLabel('RETARDO'),
    'Retardo (minutos no disponibles)',
  );
  assert.equal(types.punctualityLabel('RETARDO', null), 'Retardo (minutos no disponibles)');
  assert.equal(types.punctualityLabel('RETARDO', NaN), 'Retardo (minutos no disponibles)');
  assert.ok(!types.punctualityLabel('RETARDO').includes('+0'));
  assert.equal(types.lateMinutesOrNull(7), 7);
  assert.equal(types.lateMinutesOrNull(0), 0);
  assert.equal(types.lateMinutesOrNull(undefined), null);
  assert.equal(types.lateMinutesOrNull(null), null);
  assert.equal(types.lateMinutesOrNull(NaN), null);

  // D: el mapper del backend no inventa minutos; conserva RETARDO y el marcador.
  const backendDelay = api.mapBackendAttendanceRecord({
    ...backendBase,
    tipo: 'ENTRADA',
    estatusPuntualidad: 'RETARDO',
  });
  assert.equal(backendDelay.punctualityStatus, 'RETARDO');
  assert.equal(backendDelay.lateMinutes, undefined);
  assert.equal(types.punctualityLabel(backendDelay.punctualityStatus, backendDelay.lateMinutes),
    'Retardo (minutos no disponibles)');
  const legacyDelay = { ...backendDelay, lateMinutes: 12 };
  assert.equal(types.punctualityLabel(legacyDelay.punctualityStatus, legacyDelay.lateMinutes),
    'Retardo (+12 min)');

  // C/D: coherencia estática entre reportes, kiosco, dashboard y exportación.
  const srcRoot = 'C:/Users/DELL/Downloads/registro-asistencia-aifa/frontend/src';
  const reportSrc = readFileSync(`${srcRoot}/components/admin/AttendanceReports.tsx`, 'utf8');
  const kioskSrc = readFileSync(`${srcRoot}/components/kiosk/WebcamCapture.tsx`, 'utf8');
  const dashboardSrc = readFileSync(`${srcRoot}/components/admin/DashboardOverview.tsx`, 'utf8');
  const exportSrc = readFileSync(`${srcRoot}/utils/exportUtils.ts`, 'utf8');
  for (const [name, source] of [
    ['AttendanceReports', reportSrc],
    ['WebcamCapture', kioskSrc],
    ['exportUtils', exportSrc],
  ] as const) {
    assert.ok(source.includes('punctualityLabel'), `${name} debe usar la etiqueta centralizada`);
    assert.ok(!source.includes("return 'En horario'"), `${name} no debe usar 'En horario'`);
    assert.ok(!source.includes('function punctualityLabel'), `${name} no debe redefine la etiqueta`);
  }
  assert.ok(dashboardSrc.includes('lateMinutesOrNull'));
  assert.ok(dashboardSrc.includes('LATE_MINUTES_UNAVAILABLE'));
  assert.ok(exportSrc.includes('lateMinutesOrNull'));
  assert.ok(exportSrc.includes('LATE_MINUTES_UNAVAILABLE'));
  assert.ok(!exportSrc.includes('lateMinutes ?? 0'));

  // B/E: normalizadores y marcador siguen vigentes.
  assert.equal(types.parsePunctualityStatus('EN_HORARIO'), 'NO_APLICA');
  assert.equal(types.parsePunctualityStatus('SALIDA__ANTICIPADA'), 'SALIDA_ANTICIPADA');
  assert.equal(byId.get('r2')?.punctualityStatusRaw, undefined);
  assert.equal(byId.get('r4')?.punctualityStatusRaw, undefined);

  console.log('ALL_C_AND_D_TESTS_PASSED');
  console.log('ALL_FINAL_OBSERVATIONS_TESTS_PASSED');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
