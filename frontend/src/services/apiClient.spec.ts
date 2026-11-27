import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiCreateEmployee,
  apiGetAttendancePhoto,
  apiGetDailyLogs,
  apiGetEmployeeByNumber,
  apiRegistrarFotoBiometrica,
  apiUpdateEmployee,
  getStoredToken,
  setStoredToken,
} from './apiClient';

function createStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

describe('admin API authentication', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage());
    vi.stubGlobal('sessionStorage', createStorage());
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async () =>
        new Response(
          JSON.stringify({
            id: 'employee-1',
            numeroEmpleado: '100',
            nombreCompleto: 'Empleado de Prueba',
            estado: 'ACTIVO',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the selected remember mode as the single source of the stored token', () => {
    setStoredToken('old-token', true);
    setStoredToken('session-token', false);

    expect(localStorage.getItem('cargo_jwt_token')).toBeNull();
    expect(sessionStorage.getItem('cargo_jwt_token')).toBe('session-token');
    expect(getStoredToken()).toBe('session-token');

    setStoredToken('remembered-token', true);

    expect(sessionStorage.getItem('cargo_jwt_token')).toBeNull();
    expect(localStorage.getItem('cargo_jwt_token')).toBe('remembered-token');
    expect(getStoredToken()).toBe('remembered-token');
  });

  it('sends the stored bearer token on employee create and update requests', async () => {
    setStoredToken('admin-jwt');

    await apiCreateEmployee({
      numeroEmpleado: '100',
      nombreCompleto: 'Empleado de Prueba',
    });
    await apiUpdateEmployee('100', { nombreCompleto: 'Empleado Actualizado' });

    const fetchMock = vi.mocked(fetch);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, init] of fetchMock.mock.calls) {
      expect(new Headers(init?.headers).get('Authorization')).toBe(
        'Bearer admin-jwt',
      );
    }
  });

  it('looks up a kiosk employee through the public number endpoint without an admin token', async () => {
    const employee = await apiGetEmployeeByNumber('100');

    expect(employee?.employeeNumber).toBe('100');
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/empleados/100');
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization'),
    ).toBeNull();
  });

  it('associates daily attendance returned by Express with the queried employee', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          eventos: ['ENTRADA'],
          siguiente: 'SALIDA_A_COMIDA',
          asistencias: [
            {
              id: 'attendance-1',
              tipo: 'ENTRADA',
              fecha: '2026-11-26',
              hora: '09:00:00',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const dailyLogs = await apiGetDailyLogs('25156');

    expect(dailyLogs.asistencias[0]?.employeeNumber).toBe('25156');
    expect(dailyLogs.eventos).toEqual(['ENTRADA']);
  });

  it('downloads evidence as an authenticated image blob', async () => {
    setStoredToken('admin-jwt');
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' },
      }),
    );

    const photo = await apiGetAttendancePhoto('attendance-1');

    expect(photo.type).toBe('image/jpeg');
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      '/api/asistencias/attendance-1/fotografia',
    );
    expect(
      new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization'),
    ).toBe('Bearer admin-jwt');
  });

  it('surfaces protected evidence endpoint errors instead of treating JSON as an image', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ mensaje: 'No autenticado.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(apiGetAttendancePhoto('attendance-1')).rejects.toMatchObject({
      message: 'No autenticado.',
      status: 401,
    } satisfies Partial<ApiError>);
  });

  it('surfaces facial duplicate conflicts returned by FastAPI', async () => {
    const duplicateMessage =
      'El rostro ya está asociado al empleado 200 (Empleado Existente).';
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response(new Uint8Array([0xff, 0xd8, 0xff]), {
          status: 200,
          headers: { 'Content-Type': 'image/jpeg' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: duplicateMessage }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    await expect(
      apiRegistrarFotoBiometrica({
        nombre: 'Empleado Nuevo',
        numeroEmpleado: '100',
        area: 'Operaciones',
        sede: 'AIFA',
        estado: 'ACTIVO',
        fotoBase64: 'data:image/jpeg;base64,/9j/',
      }),
    ).rejects.toThrow(duplicateMessage);
  });
});
