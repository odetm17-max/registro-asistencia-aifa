import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceRecord } from '../types';

vi.mock('./apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apiClient')>();
  return {
    ...actual,
    apiAddAttendanceRecord: vi.fn(),
    apiCreateEmployee: vi.fn(),
    apiGetDailyLogs: vi.fn(),
    apiGetEmployeeByNumber: vi.fn(),
    apiLogin: vi.fn(),
    apiUpdateEmployee: vi.fn(),
  };
});

import {
  ApiError,
  apiAddAttendanceRecord,
  apiCreateEmployee,
  apiGetDailyLogs,
  apiGetEmployeeByNumber,
  apiLogin,
  apiUpdateEmployee,
} from './apiClient';
import {
  addAttendanceRecord,
  authenticateAdmin,
  fetchDailyLogsFromBackend,
  saveEmployee,
  syncEmployeeByNumberFromBackend,
  syncDailyLogsFromBackend,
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
    vi.mocked(apiLogin).mockReset();
    vi.mocked(apiUpdateEmployee).mockReset();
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

  it('does not cache an attendance event when the backend rejects the save', async () => {
    vi.mocked(apiAddAttendanceRecord).mockRejectedValue(new Error('rejected'));

    await expect(addAttendanceRecord(record('local-id', '100'))).rejects.toThrow('rejected');

    expect(storedRecords()).toEqual([]);
  });

  it('stores the server identity after a successful attendance save', async () => {
    vi.mocked(apiAddAttendanceRecord).mockResolvedValue({
      asistencia: { id: 'server-id' },
      timestamp: '2026-05-04T09:00:00.000Z',
    });

    await expect(
      addAttendanceRecord(record('local-id', '100')),
    ).resolves.toMatchObject({ id: 'server-id' });

    expect(storedRecords().map(({ id }) => id)).toEqual(['server-id']);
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
    vi.mocked(apiCreateEmployee).mockResolvedValue(cachedEmployee);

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
});
