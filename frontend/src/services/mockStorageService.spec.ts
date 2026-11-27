import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttendanceRecord } from '../types';

vi.mock('./apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apiClient')>();
  return {
    ...actual,
    apiAddAttendanceRecord: vi.fn(),
    apiGetDailyLogs: vi.fn(),
  };
});

import {
  apiAddAttendanceRecord,
  apiGetDailyLogs,
} from './apiClient';
import {
  addAttendanceRecord,
  syncDailyLogsFromBackend,
} from './mockStorageService';

const storage = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
};
const attendanceKey = 'cargo_attendance_v1';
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
    vi.mocked(apiGetDailyLogs).mockReset();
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

    await addAttendanceRecord(record('local-id', '100'));

    expect(storedRecords().map(({ id }) => id)).toEqual(['server-id']);
  });
});
