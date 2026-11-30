import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceRecord, EventType } from '../types';

vi.mock('./apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apiClient')>();
  return {
    ...actual,
    apiAddAttendanceRecord: vi.fn(),
    apiCreateEmployee: vi.fn(),
    apiDeleteEmployee: vi.fn(),
    apiGetDailyLogs: vi.fn(),
    apiGetEmployeeByNumber: vi.fn(),
    apiGetEmployees: vi.fn(),
    apiLogin: vi.fn(),
    apiToggleEmployeeStatus: vi.fn(),
    apiUpdateAdminPassword: vi.fn(),
    apiUpdateEmployee: vi.fn(),
  };
});

import {
  ApiError,
  apiAddAttendanceRecord,
  apiCreateEmployee,
  apiDeleteEmployee,
  apiGetDailyLogs,
  apiGetEmployeeByNumber,
  apiGetEmployees,
  apiLogin,
  apiToggleEmployeeStatus,
  apiUpdateAdminPassword,
  apiUpdateEmployee,
} from './apiClient';
import {
  addAttendanceRecord,
  authenticateAdmin,
  deleteEmployee,
  fetchDailyLogsFromBackend,
  getAdminUser,
  registerAdminUser,
  updateAdminPassword,
  saveEmployee,
  syncEmployeeByNumberFromBackend,
  syncDailyLogsFromBackend,
  syncEmployeesFromBackend,
  toggleEmployeeStatus,
  type NewAttendanceInput,
} from './mockStorageService';

const storage = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
};
const attendanceKey = 'cargo_attendance_v1';
const employeesKey = 'cargo_employees_v1';
const date = '2026-05-04';

function record(
  id: string,
  employeeNumber: string,
  recordDate = date,
): AttendanceRecord {
  return {
    id,
    employeeNumber,
    employeeName: `Empleado ${employeeNumber}`,
    eventType: 'ENTRADA',
    punctualityStatus: 'A_TIEMPO',
    date: recordDate,
    time: '09:00:00',
    timestamp: new Date(`${recordDate}T09:00:00`).getTime(),
    sede: null,
    area: null,
    fotografiaId: null,
    photoUrl: 'data:image/jpeg;base64,photo',
    lateMinutes: 0,
  };
}

function newAttendance(eventType: EventType = 'ENTRADA'): NewAttendanceInput {
  return {
    employee: {
      employeeNumber: '100',
      fullName: 'Empleado 100',
      sede: 'Terminal A',
      area: 'Operaciones',
    },
    eventType,
    photoBase64: 'data:image/jpeg;base64,photo',
  };
}

function storedRecords(): AttendanceRecord[] {
  return JSON.parse(storage.get(attendanceKey) || '[]') as AttendanceRecord[];
}

describe('kiosk attendance cache', () => {
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', localStorageMock);
    vi.mocked(apiAddAttendanceRecord).mockReset();
    vi.mocked(apiCreateEmployee).mockReset();
    vi.mocked(apiGetDailyLogs).mockReset();
    vi.mocked(apiGetEmployeeByNumber).mockReset();
    vi.mocked(apiGetEmployees).mockReset();
    vi.mocked(apiLogin).mockReset();
    vi.mocked(apiUpdateEmployee).mockReset();
    vi.mocked(apiToggleEmployeeStatus).mockReset();
    vi.mocked(apiDeleteEmployee).mockReset();
    vi.mocked(apiUpdateAdminPassword).mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('replaces only the queried employee and date, including an empty server day', async () => {
    const employeeDay = record('stale', '100');
    const otherEmployee = record('other', '200');
    const previousDay = record('previous', '100', '2026-05-03');
    storage.set(attendanceKey, JSON.stringify([employeeDay, otherEmployee, previousDay]));
    vi.mocked(apiGetDailyLogs).mockResolvedValue({
      eventos: [],
      siguiente: 'ENTRADA',
      asistencias: [],
    });

    await expect(syncDailyLogsFromBackend('100', date)).resolves.toEqual([]);

    expect(storedRecords()).toEqual([otherEmployee, previousDay]);
  });

  it('keeps the existing cache unchanged when the daily-log request fails', async () => {
    const cached = record('cached', '100');
    const otherEmployee = record('other', '200');
    storage.set(attendanceKey, JSON.stringify([cached, otherEmployee]));
    vi.mocked(apiGetDailyLogs).mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    await expect(syncDailyLogsFromBackend('100', date)).resolves.toEqual([cached]);

    expect(storedRecords()).toEqual([cached, otherEmployee]);
  });

  it('returns server progress and replaces only that employee day in the cache', async () => {
    const stale = record('stale', '100');
    const otherEmployee = record('other', '200');
    const previousDay = record('previous', '100', '2026-05-03');
    const serverRecord = record('server', '100');
    storage.set(
      attendanceKey,
      JSON.stringify([stale, otherEmployee, previousDay]),
    );
    vi.mocked(apiGetDailyLogs).mockResolvedValue({
      eventos: ['ENTRADA'],
      siguiente: 'SALIDA_A_COMER',
      asistencias: [serverRecord],
    });

    await expect(
      fetchDailyLogsFromBackend('100', date),
    ).resolves.toEqual({
      records: [serverRecord],
      nextEvent: 'SALIDA_A_COMER',
    });

    expect(storedRecords()).toEqual([
      otherEmployee,
      previousDay,
      serverRecord,
    ]);
  });

  it('propagates server progress failures for automatic kiosk marking', async () => {
    vi.mocked(apiGetDailyLogs).mockRejectedValue(new Error('Express offline'));

    await expect(
      fetchDailyLogsFromBackend('100', date),
    ).rejects.toThrow('Express offline');
  });

  it('returns server records even when the browser date differs from the server day', async () => {
    // Ej. 19:30 en México = día siguiente en UTC: el filtro por fecha del cliente los ocultaba.
    const serverRecord = record('server', '100', '2026-05-04');
    vi.mocked(apiGetDailyLogs).mockResolvedValue({
      eventos: ['ENTRADA'],
      siguiente: 'SALIDA_A_COMER',
      asistencias: [serverRecord],
    });

    await expect(
      fetchDailyLogsFromBackend('100', '2026-05-05'),
    ).resolves.toEqual({ records: [serverRecord], nextEvent: 'SALIDA_A_COMER' });
    expect(storedRecords()).toEqual([serverRecord]);
  });

  it('does not cache an attendance event when the backend rejects the save', async () => {
    vi.mocked(apiAddAttendanceRecord).mockRejectedValue(new Error('rejected'));

    await expect(addAttendanceRecord(newAttendance())).rejects.toThrow('rejected');

    expect(storedRecords()).toEqual([]);
  });

  it('builds the saved record from Express punctuality, date and time', async () => {
    vi.mocked(apiAddAttendanceRecord).mockResolvedValue({
      tipo: 'ENTRADA',
      estatusPuntualidad: 'RETARDO',
      siguiente: 'SALIDA_A_COMER',
      asistencia: { id: 'server-id' },
      fotografiaId: 'photo-id',
      timestamp: '2026-05-05T01:30:00.000Z',
      fecha: '2026-05-04',
      hora: '19:30:00',
    });

    const saved = await addAttendanceRecord(newAttendance());

    expect(saved.nextEvent).toBe('SALIDA_A_COMER');
    expect(saved.record).toMatchObject({
      id: 'server-id',
      eventType: 'ENTRADA',
      punctualityStatus: 'RETARDO',
      date: '2026-05-04',
      time: '19:30:00',
      fotografiaId: 'photo-id',
    });
    // Sin minutos reales de Express no se inventa un 0.
    expect(saved.record.lateMinutes).toBeUndefined();
    expect(storedRecords().map(({ id }) => id)).toEqual(['server-id']);
    // La foto base64 se envía a Express pero no se guarda en localStorage.
    expect(storage.get(attendanceKey)).not.toContain('base64');
  });

  it('keeps the real late and early-leave minutes returned by Express', async () => {
    vi.mocked(apiAddAttendanceRecord).mockResolvedValue({
      tipo: 'ENTRADA',
      estatusPuntualidad: 'RETARDO',
      minutosRetardo: 12,
      minutosSalidaAnticipada: null,
      siguiente: 'SALIDA_A_COMER',
      asistencia: { id: 'server-id' },
      timestamp: '2026-05-04T15:12:00.000Z',
      fecha: '2026-05-04',
      hora: '09:12:00',
    });

    const { record } = await addAttendanceRecord(newAttendance());

    expect(record.lateMinutes).toBe(12);
    expect(record.earlyLeaveMinutes).toBeUndefined();
  });

  it('falls back to the serialized Prisma date/time and reports a completed day', async () => {
    vi.mocked(apiAddAttendanceRecord).mockResolvedValue({
      tipo: 'SALIDA',
      estatusPuntualidad: 'A_TIEMPO',
      siguiente: 'JORNADA_COMPLETADA',
      asistencia: {
        id: 'server-id',
        fecha: '2026-05-04T00:00:00.000Z',
        hora: '1970-01-01T18:02:10.000Z',
      },
      timestamp: '2026-05-05T00:02:10.000Z',
    });

    const saved = await addAttendanceRecord(newAttendance('SALIDA'));

    expect(saved.nextEvent).toBeNull();
    expect(saved.record).toMatchObject({ date: '2026-05-04', time: '18:02:10' });
  });

  it('rejects a save response without the attendance id', async () => {
    vi.mocked(apiAddAttendanceRecord).mockResolvedValue({ mensaje: 'ok' });

    await expect(addAttendanceRecord(newAttendance())).rejects.toThrow(
      'Express no confirmó el identificador',
    );
    expect(storedRecords()).toEqual([]);
  });

  it('propagates backend employee-creation errors without caching the employee', async () => {
    vi.mocked(apiCreateEmployee).mockRejectedValue(new Error('backend rejected'));

    await expect(
      saveEmployee({
        id: '',
        employeeNumber: '90001',
        fullName: 'Empleado Nuevo',
        sede: 'Sede Central',
        area: 'Área de Prueba',
        status: 'ACTIVO',
        registeredAt: new Date().toISOString(),
      }),
    ).rejects.toThrow('backend rejected');

    const employees = JSON.parse(
      storage.get('cargo_employees_v1') || '[]',
    ) as Array<{ employeeNumber: string }>;
    expect(employees.some((employee) => employee.employeeNumber === '90001')).toBe(false);
  });

  it('creates an employee in the backend when a cached employee is missing there', async () => {
    const cachedEmployee = {
      id: 'local-25156',
      employeeNumber: '25156',
      fullName: 'Empleado Anterior',
      sede: 'Sede Central',
      area: 'Área de Prueba',
      status: 'ACTIVO' as const,
      registeredAt: new Date().toISOString(),
    };
    storage.set(employeesKey, JSON.stringify([cachedEmployee]));
    vi.mocked(apiUpdateEmployee).mockRejectedValue(
      new ApiError('Empleado no encontrado.', 404),
    );
    vi.mocked(apiCreateEmployee).mockResolvedValue({
      ...cachedEmployee,
      fullName: 'Empleado Actualizado',
    });

    await saveEmployee({ ...cachedEmployee, fullName: 'Empleado Actualizado' });

    expect(apiUpdateEmployee).toHaveBeenCalledOnce();
    expect(apiCreateEmployee).toHaveBeenCalledOnce();
    expect(vi.mocked(apiUpdateEmployee).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(apiCreateEmployee).mock.invocationCallOrder[0],
    );
    const employees = JSON.parse(
      storage.get(employeesKey) || '[]',
    ) as typeof cachedEmployee[];
    expect(employees[0].fullName).toBe('Empleado Actualizado');
  });

  it('propagates update errors other than not-found without trying to create', async () => {
    const cachedEmployee = {
      id: 'local-25156',
      employeeNumber: '25156',
      fullName: 'Empleado Anterior',
      sede: 'Sede Central',
      area: 'Área de Prueba',
      status: 'ACTIVO' as const,
      registeredAt: new Date().toISOString(),
    };
    storage.set(employeesKey, JSON.stringify([cachedEmployee]));
    vi.mocked(apiUpdateEmployee).mockRejectedValue(
      new ApiError('Error interno.', 500),
    );

    await expect(
      saveEmployee({ ...cachedEmployee, fullName: 'Empleado Actualizado' }),
    ).rejects.toThrow('Error interno.');

    expect(apiCreateEmployee).not.toHaveBeenCalled();
    const employees = JSON.parse(
      storage.get(employeesKey) || '[]',
    ) as typeof cachedEmployee[];
    expect(employees[0].fullName).toBe('Empleado Anterior');
  });

  describe('catalog references on employee save', () => {
    const SEDE = '11111111-1111-4111-8111-111111111111';
    const AREA = '22222222-2222-4222-8222-222222222222';
    const TURNO = '33333333-3333-4333-8333-333333333333';
    const OTRO_TURNO = '44444444-4444-4444-8444-444444444444';
    const stored = {
      id: '25156',
      employeeNumber: '25156',
      fullName: 'Empleado Importado',
      sede: 'Terminal A',
      area: 'Operaciones',
      turno: 'Matutino',
      sedeId: SEDE,
      areaId: AREA,
      turnoId: TURNO,
      status: 'ACTIVO' as const,
      registeredAt: '2026-05-01T12:00:00.000Z',
    };

    function lastUpdateBody() {
      return vi.mocked(apiUpdateEmployee).mock.calls.at(-1)?.[1];
    }

    it('re-sends the same catalog IDs when only the name changes', async () => {
      storage.set(employeesKey, JSON.stringify([stored]));
      vi.mocked(apiUpdateEmployee).mockResolvedValue({ ...stored, fullName: 'Nombre Nuevo' });

      await saveEmployee({ ...stored, fullName: 'Nombre Nuevo' });

      expect(lastUpdateBody()).toEqual({
        nombreCompleto: 'Nombre Nuevo',
        sedeId: SEDE,
        areaId: AREA,
        turnoId: TURNO,
        estado: 'ACTIVO',
      });
    });

    it('omits unknown (undefined) IDs so Express keeps the stored values', async () => {
      storage.set(employeesKey, JSON.stringify([stored]));
      vi.mocked(apiUpdateEmployee).mockResolvedValue(stored);

      await saveEmployee({
        ...stored,
        sedeId: undefined,
        areaId: undefined,
        turnoId: undefined,
      });

      const body = lastUpdateBody();
      expect(body).toEqual({ nombreCompleto: stored.fullName, estado: 'ACTIVO' });
      expect(body).not.toHaveProperty('sedeId');
      expect(body).not.toHaveProperty('turnoId');
    });

    it('sends null only when the user explicitly unassigns, and changes the turno', async () => {
      storage.set(employeesKey, JSON.stringify([stored]));
      vi.mocked(apiUpdateEmployee).mockResolvedValue({
        ...stored,
        areaId: null,
        area: '',
        turnoId: OTRO_TURNO,
        turno: 'Vespertino',
      });

      const saved = await saveEmployee({ ...stored, areaId: null, turnoId: OTRO_TURNO });

      expect(lastUpdateBody()).toMatchObject({
        sedeId: SEDE,
        areaId: null,
        turnoId: OTRO_TURNO,
      });
      // El caché guarda lo confirmado por Express, no el borrador.
      expect(saved).toMatchObject({ areaId: null, turnoId: OTRO_TURNO, turno: 'Vespertino' });
      expect(JSON.parse(storage.get(employeesKey) || '[]')[0]).toMatchObject({
        turnoId: OTRO_TURNO,
      });
    });

    it('creates a new employee with the selected catalog IDs', async () => {
      const draft = {
        id: '',
        employeeNumber: '90002',
        fullName: 'Empleado Nuevo',
        sede: 'Terminal A',
        area: 'Operaciones',
        sedeId: SEDE,
        areaId: AREA,
        turnoId: TURNO,
        status: 'ACTIVO' as const,
        registeredAt: '2026-05-01T12:00:00.000Z',
      };
      vi.mocked(apiCreateEmployee).mockResolvedValue({ ...draft, id: '90002' });

      await saveEmployee(draft);

      expect(apiCreateEmployee).toHaveBeenCalledWith({
        numeroEmpleado: '90002',
        nombreCompleto: 'Empleado Nuevo',
        sedeId: SEDE,
        areaId: AREA,
        turnoId: TURNO,
        estado: 'ACTIVO',
      });
    });
  });

  it('never falls back to seed employees when Express is unreachable', async () => {
    vi.mocked(apiGetEmployees).mockRejectedValue(new ApiError('Sesión no válida.', 401));

    await expect(syncEmployeesFromBackend()).resolves.toEqual([]);
    expect(storage.has(employeesKey)).toBe(false);
  });

  it('replaces the cache with an empty server directory instead of keeping stale employees', async () => {
    storage.set(
      employeesKey,
      JSON.stringify([{ employeeNumber: '12345', fullName: 'Empleado de Prueba' }]),
    );
    vi.mocked(apiGetEmployees).mockResolvedValue([]);

    await expect(syncEmployeesFromBackend()).resolves.toEqual([]);
    expect(JSON.parse(storage.get(employeesKey) || 'null')).toEqual([]);
  });

  it('does not grant an admin session when the backend cannot issue a JWT', async () => {
    vi.mocked(apiLogin).mockResolvedValue({
      ok: false,
      status: 0,
      error: 'No se pudo conectar con el servidor',
    });

    await expect(
      authenticateAdmin('admin', 'cargo2026'),
    ).rejects.toThrow('No se pudo conectar con el servidor');
  });

  it('uses the backend employee even when the kiosk cache has stale details', async () => {
    const cachedEmployee = {
      id: 'local-25156',
      employeeNumber: '25156',
      fullName: 'Nombre local obsoleto',
      sede: 'Sede Central',
      area: 'Área de Prueba',
      status: 'INACTIVO' as const,
      registeredAt: new Date().toISOString(),
    };
    const serverEmployee = {
      ...cachedEmployee,
      id: 'database-25156',
      fullName: 'Nombre desde Express',
      status: 'ACTIVO' as const,
    };
    storage.set(employeesKey, JSON.stringify([cachedEmployee]));
    vi.mocked(apiGetEmployeeByNumber).mockResolvedValue(serverEmployee);

    await expect(
      syncEmployeeByNumberFromBackend('25156'),
    ).resolves.toEqual(serverEmployee);

    const employees = JSON.parse(
      storage.get(employeesKey) || '[]',
    ) as typeof serverEmployee[];
    expect(employees[0]).toEqual(serverEmployee);
  });

  it('does not accept a cached employee when Express reports it missing', async () => {
    const cachedEmployee = {
      id: 'local-25156',
      employeeNumber: '25156',
      fullName: 'Nombre local obsoleto',
      sede: 'Sede Central',
      area: 'Área de Prueba',
      status: 'ACTIVO' as const,
      registeredAt: new Date().toISOString(),
    };
    storage.set(employeesKey, JSON.stringify([cachedEmployee]));
    vi.mocked(apiGetEmployeeByNumber).mockResolvedValue(null);

    await expect(
      syncEmployeeByNumberFromBackend('25156'),
    ).resolves.toBeNull();
    expect(JSON.parse(storage.get(employeesKey) || '[]')).toEqual([
      cachedEmployee,
    ]);
  });
  describe('audited deactivation and deletion', () => {
    const active = {
      id: '100',
      employeeNumber: '100',
      fullName: 'Empleado 100',
      sede: 'Terminal A',
      area: 'Operaciones',
      status: 'ACTIVO' as const,
      registeredAt: '2026-05-01T12:00:00.000Z',
    };
    const inactive = {
      ...active,
      status: 'INACTIVO' as const,
      fechaBaja: '2026-11-30T18:00:00.000Z',
      motivoBaja: 'Renuncia voluntaria',
    };
    const cached = () =>
      JSON.parse(storage.get(employeesKey) || '[]') as Array<typeof inactive>;

    it('deactivates with the reason and caches the employee confirmed by Express', async () => {
      storage.set(employeesKey, JSON.stringify([active]));
      vi.mocked(apiToggleEmployeeStatus).mockResolvedValue(inactive);

      await expect(toggleEmployeeStatus('100', 'Renuncia voluntaria')).resolves.toEqual(inactive);

      expect(apiToggleEmployeeStatus).toHaveBeenCalledWith('100', 'INACTIVO', 'Renuncia voluntaria');
      expect(cached()[0]).toMatchObject({ status: 'INACTIVO', motivoBaja: 'Renuncia voluntaria' });
    });

    it('does not change the cache when Express rejects the status change', async () => {
      storage.set(employeesKey, JSON.stringify([active]));
      vi.mocked(apiToggleEmployeeStatus).mockRejectedValue(new ApiError('Para dar de baja indique el motivo.', 400));

      await expect(toggleEmployeeStatus('100')).rejects.toThrow('Para dar de baja indique el motivo.');
      expect(cached()[0].status).toBe('ACTIVO');
    });

    it('keeps an employee with history as INACTIVO after a logical deletion', async () => {
      storage.set(employeesKey, JSON.stringify([active]));
      vi.mocked(apiDeleteEmployee).mockResolvedValue({
        tipo: 'BAJA_LOGICA',
        mensaje: 'Baja lógica.',
        empleado: inactive,
      });

      const result = await deleteEmployee('100', 'Renuncia voluntaria');

      expect(result.tipo).toBe('BAJA_LOGICA');
      expect(cached()).toHaveLength(1);
      expect(cached()[0].status).toBe('INACTIVO');
    });

    it('removes the employee from the cache only when Express really deleted it', async () => {
      storage.set(employeesKey, JSON.stringify([active]));
      vi.mocked(apiDeleteEmployee).mockResolvedValue({
        tipo: 'ELIMINADO',
        mensaje: 'Eliminado.',
        empleado: null,
      });

      await deleteEmployee('100', 'Alta duplicada por error');
      expect(cached()).toEqual([]);
    });

    it('propagates deletion errors without touching the cache', async () => {
      storage.set(employeesKey, JSON.stringify([active]));
      vi.mocked(apiDeleteEmployee).mockRejectedValue(new ApiError('Error al eliminar empleado.', 500));

      await expect(deleteEmployee('100', 'Motivo válido')).rejects.toThrow('Error al eliminar empleado.');
      expect(cached()).toHaveLength(1);
    });

    it('sends motivoBaja when an employee is created as INACTIVO', async () => {
      vi.mocked(apiCreateEmployee).mockResolvedValue(inactive);

      await saveEmployee({ ...active, id: '', status: 'INACTIVO', motivoBaja: 'Alta pendiente de contrato' });

      expect(apiCreateEmployee).toHaveBeenCalledWith(
        expect.objectContaining({ estado: 'INACTIVO', motivoBaja: 'Alta pendiente de contrato' }),
      );
    });
  });
  describe('admin account backed by PostgreSQL', () => {
    it('keeps the profile from the login response instead of invented local data', async () => {
      vi.mocked(apiLogin).mockResolvedValue({
        ok: true,
        status: 200,
        data: {
          token: 'jwt',
          id: 'a1',
          usuario: 'admin',
          rol: 'SUPERADMIN',
          email: null,
          debeCambiarPassword: true,
          ultimoAcceso: null,
        },
      });

      const user = await authenticateAdmin('admin', 'Kp7#xMq2aRt9');

      expect(user).toMatchObject({
        id: 'a1',
        username: 'admin',
        email: '',
        rol: 'SUPERADMIN',
        mustChangePassword: true,
        ultimoAcceso: null,
      });
    });

    it('propagates the real Express error and keeps the pending change when the password is rejected', async () => {
      vi.mocked(apiLogin).mockResolvedValue({
        ok: true,
        status: 200,
        data: { token: 'jwt', id: 'a1', usuario: 'admin', debeCambiarPassword: true },
      });
      await authenticateAdmin('admin', 'Temporal#2026');
      vi.mocked(apiUpdateAdminPassword).mockResolvedValue({
        ok: false,
        status: 400,
        error: 'La contraseña actual es incorrecta.',
      });

      await expect(updateAdminPassword('Nueva#Clave2026', 'mala')).rejects.toThrow(
        'La contraseña actual es incorrecta.',
      );
      expect(getAdminUser().mustChangePassword).toBe(true);
    });

    it('clears the pending change only after Express confirms the new password', async () => {
      vi.mocked(apiLogin).mockResolvedValue({
        ok: true,
        status: 200,
        data: { token: 'jwt', id: 'a1', usuario: 'admin', debeCambiarPassword: true },
      });
      await authenticateAdmin('admin', 'Temporal#2026');
      vi.mocked(apiUpdateAdminPassword).mockResolvedValue({ ok: true, status: 200, data: {} });

      await updateAdminPassword('Nueva#Clave2026', 'Temporal#2026');

      expect(apiUpdateAdminPassword).toHaveBeenCalledWith('Temporal#2026', 'Nueva#Clave2026');
      expect(getAdminUser().mustChangePassword).toBe(false);
    });
  });
  it('rejects a non-corporate email before contacting the server', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    await expect(
      registerAdminUser({
        username: 'operador2',
        email: 'operador2@gmail.com',
        password: 'Operador#2026',
        authorizationCode: 'CARGA-AEREA-2026',
      }),
    ).resolves.toEqual({
      ok: false,
      error: 'El correo del administrador debe pertenecer al dominio @carga-aerea.com.',
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
