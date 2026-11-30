import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_PASSWORD_CHANGE_REQUIRED,
  ADMIN_SESSION_EXPIRED,
  ApiError,
  adminSessionEvents,
  apiGetAdminMe,
  apiListAdmins,
  apiLogin,
  apiResetAdminPassword,
  apiUpdateAdminEmail,
  apiCorrectAttendance,
  apiCreateEmployee,
  apiDeleteAttendance,
  apiDeleteEmployee,
  apiToggleEmployeeStatus,
  mapBackendEmployee,
  apiGetAttendancePhoto,
  apiCreateEnrollmentAuthorization,
  apiGetEnrollmentSession,
  apiMarkAttendanceByFace,
  apiUploadEnrollmentCapture,
  apiDownloadAttendanceExport,
  apiGetAttendancePage,
  apiGetDashboardSummary,
  apiGetEmployeeByNumber,
  apiGetEmployees,
  apiGetSedes,
  apiGetTurnos,
  apiRegistrarFotoBiometrica,
  catalogTimeLabel,
  apiUpdateEmployee,
  getStoredToken,
  setStoredToken,
} from './apiClient';

function removeTokenForKiosk() {
  localStorage.removeItem('cargo_jwt_token');
  sessionStorage.removeItem('cargo_jwt_token');
}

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

  it('looks up an employee by number with the admin session (no longer public)', async () => {
    setStoredToken('admin-jwt');
    const employee = await apiGetEmployeeByNumber('100');

    expect(employee?.employeeNumber).toBe('100');
    const fetchMock = vi.mocked(fetch);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/empleados/100');
    expect(new Headers(fetchMock.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe('Bearer admin-jwt');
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

  it('registers an attached biometric photo through Express (never directly to FastAPI)', async () => {
    setStoredToken('admin-jwt');
    const duplicateMessage =
      'El rostro ya está asociado al empleado 200 (Empleado Existente).';
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ mensaje: duplicateMessage }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(
      apiRegistrarFotoBiometrica('100', 'data:image/jpeg;base64,/9j/4AAQ'),
    ).rejects.toThrow(duplicateMessage);
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
    expect(url).toBe('/api/biometria/empleados/100/fotos');
    expect(String(url)).not.toContain('face-api');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer admin-jwt');
    expect(JSON.parse(String(init?.body))).toEqual({ fotoBase64: 'data:image/jpeg;base64,/9j/4AAQ' });
  });
  it('maps turnos from the catalog with readable Mexican local times', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            id: 'turno-1',
            nombre: 'Matutino',
            horaEntrada: '1970-01-01T09:00:00.000Z',
            horaSalida: '1970-01-01T18:00:00.000Z',
            toleranciaMinutos: 15,
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(apiGetTurnos()).resolves.toEqual([
      {
        id: 'turno-1',
        nombre: 'Matutino',
        horaEntrada: '09:00',
        horaSalida: '18:00',
        toleranciaMinutos: 15,
      },
    ]);
    expect(catalogTimeLabel('07:30:00')).toBe('07:30');
    expect(catalogTimeLabel(null)).toBeNull();
  });

  it('fails loudly when a catalog cannot be loaded instead of returning an empty list', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ mensaje: 'Error al listar sedes.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(apiGetSedes()).rejects.toThrow('Error al listar sedes.');
  });
  it('requests one report page with the UI filters and returns the real totals', async () => {
    setStoredToken('jwt-token');
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'a-1',
              tipo: 'ENTRADA',
              estatusPuntualidad: 'RETARDO',
              fecha: '2026-11-29',
              hora: '19:30:00',
              timestamp: '2026-11-30T01:30:00.000Z',
              numeroEmpleado: '100',
              nombre: 'Empleado 100',
              sede: 'Terminal A',
              area: 'Operaciones',
              fotografiaId: 'f-1',
              minutosRetardo: null,
            },
            {
              id: 'a-2',
              tipo: 'SALIDA',
              estatusPuntualidad: 'SALIDA_ANTICIPADA',
              minutosSalidaAnticipada: 15,
              fecha: '2026-11-29',
              hora: '16:45:00',
              numeroEmpleado: '101',
            },
          ],
          total: 120,
          page: 2,
          limit: 50,
          totalPages: 3,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const page = await apiGetAttendancePage(
      {
        month: '2026-11',
        sede: 'Terminal A',
        area: 'TODAS',
        eventType: 'ENTRADA',
        searchQuery: '  100 ',
      },
      2,
    );

    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
    const params = new URL(String(url), 'http://localhost').searchParams;
    expect(params.get('mes')).toBe('2026-11');
    expect(params.get('sede')).toBe('Terminal A');
    expect(params.has('area')).toBe(false);
    expect(params.get('tipo')).toBe('ENTRADA');
    expect(params.get('q')).toBe('100');
    expect(params.get('page')).toBe('2');
    expect(params.get('limit')).toBe('50');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer jwt-token');
    expect(page).toMatchObject({ total: 120, page: 2, totalPages: 3 });
    expect(page.data[0]).toMatchObject({
      id: 'a-1',
      date: '2026-11-29',
      sede: 'Terminal A',
      punctualityStatus: 'RETARDO',
      photoUrl: '/api/asistencias/a-1/fotografia',
    });
    expect(page.data[0].lateMinutes).toBeUndefined();
    expect(page.data[1]).toMatchObject({ earlyLeaveMinutes: 15 });
    expect(page.data[1].lateMinutes).toBeUndefined();
  });

  it('throws instead of returning an empty page when the report request fails', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ mensaje: 'Sesión no válida.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(apiGetAttendancePage({}, 1)).rejects.toMatchObject({
      message: 'Sesión no válida.',
      status: 401,
    });
  });

  it('throws when the employee directory cannot be loaded (no silent empty list)', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ mensaje: 'Sesión no válida.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(apiGetEmployees()).rejects.toBeInstanceOf(ApiError);
  });

  it('maps the dashboard summary computed by Express', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          fecha: '2026-11-29',
          empleados: { total: 10, activos: 8, inactivos: 2 },
          marcajes: {
            total: 5,
            empleadosConMarcaje: 3,
            porTipo: { ENTRADA: 3, SALIDA_A_COMER: 2, REGRESO_DE_COMIDA: 0, SALIDA: 0 },
            porPuntualidad: { A_TIEMPO: 2, RETARDO: 1, SALIDA_ANTICIPADA: 0, NO_APLICA: 2 },
            porHora: [
              { hora: 9, total: 3 },
              { hora: 14, total: 2 },
            ],
            minutosRetardoTotal: 25,
            minutosSalidaAnticipadaTotal: 0,
          },
          ultimos: [{ id: 'a-9', tipo: 'SALIDA_A_COMER', fecha: '2026-11-29', hora: '14:01:00' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const summary = await apiGetDashboardSummary();

    expect(String(vi.mocked(fetch).mock.calls.at(-1)?.[0])).toBe('/api/dashboard/resumen');
    expect(summary.fecha).toBe('2026-11-29');
    expect(summary.empleados).toEqual({ total: 10, activos: 8, inactivos: 2 });
    expect(summary.marcajes.porTipo.ENTRADA).toBe(3);
    expect(summary.marcajes.porPuntualidad.RETARDO).toBe(1);
    expect(summary.marcajes.porHora.get(9)).toBe(3);
    expect(summary.marcajes.porHora.get(10)).toBeUndefined();
    expect(summary.marcajes.minutosRetardoTotal).toBe(25);
    expect(summary.ultimos[0]).toMatchObject({ id: 'a-9', eventType: 'SALIDA_A_COMER' });
  });

  it('surfaces dashboard summary errors', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ mensaje: 'Error interno al calcular el resumen del panel.' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(apiGetDashboardSummary()).rejects.toThrow(
      'Error interno al calcular el resumen del panel.',
    );
  });

  it('downloads the server .xlsx with the report filters and its file name', async () => {
    setStoredToken('jwt-token');
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': 'attachment; filename="Asistencias_2026-11.xlsx"',
        },
      }),
    );

    const file = await apiDownloadAttendanceExport({ month: '2026-11', eventType: 'SALIDA' });

    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
    const params = new URL(String(url), 'http://localhost').searchParams;
    expect(String(url)).toMatch(/^\/api\/asistencias\/exportar\?/);
    expect(params.get('mes')).toBe('2026-11');
    expect(params.get('tipo')).toBe('SALIDA');
    expect(params.has('page')).toBe(false);
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer jwt-token');
    expect(file.filename).toBe('Asistencias_2026-11.xlsx');
    expect(file.blob.size).toBe(4);
  });

  it('surfaces export validation errors from Express', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ mensaje: 'Periodo máximo 31 días.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    await expect(
      apiDownloadAttendanceExport({ dateFrom: '2026-01-01', dateTo: '2026-03-01' }),
    ).rejects.toThrow('Periodo máximo 31 días.');
  });
  function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  function lastRequest() {
    const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
    return {
      url: String(url),
      method: init?.method,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
  }

  it('sends the correction type and reason to PATCH /api/asistencias/:id', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ mensaje: 'Asistencia corregida.' }));

    await expect(
      apiCorrectAttendance('a-1', 'SALIDA_A_COMER', 'Se registró como entrada por error'),
    ).resolves.toBe('Asistencia corregida.');
    expect(lastRequest()).toEqual({
      url: '/api/asistencias/a-1',
      method: 'PATCH',
      body: { tipo: 'SALIDA_A_COMER', motivo: 'Se registró como entrada por error' },
    });
  });

  it('surfaces the real Express error when a correction would break the sequence', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ mensaje: 'Corrección inválida: dejaría secuencia incorrecta.' }, 400),
    );

    await expect(
      apiCorrectAttendance('a-1', 'SALIDA', 'Motivo de prueba'),
    ).rejects.toMatchObject({ message: 'Corrección inválida: dejaría secuencia incorrecta.', status: 400 });
  });

  it('sends the reason in the body of DELETE /api/asistencias/:id', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ mensaje: 'Asistencia eliminada.' }));

    await apiDeleteAttendance('a-2', 'Marcaje duplicado por doble toque');

    expect(lastRequest()).toEqual({
      url: '/api/asistencias/a-2',
      method: 'DELETE',
      body: { motivo: 'Marcaje duplicado por doble toque' },
    });
  });

  it('reports a logical deletion (BAJA_LOGICA) with the inactive employee', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({
        mensaje: 'Baja lógica.',
        tipo: 'BAJA_LOGICA',
        empleado: {
          numeroEmpleado: '100',
          nombreCompleto: 'Empleado 100',
          estado: 'INACTIVO',
          fechaBaja: '2026-11-30T18:00:00.000Z',
          motivoBaja: 'Renuncia voluntaria',
        },
      }),
    );

    const result = await apiDeleteEmployee('100', 'Renuncia voluntaria');

    expect(lastRequest()).toMatchObject({ method: 'DELETE', body: { motivo: 'Renuncia voluntaria' } });
    expect(result.tipo).toBe('BAJA_LOGICA');
    expect(result.empleado).toMatchObject({
      status: 'INACTIVO',
      fechaBaja: '2026-11-30T18:00:00.000Z',
      motivoBaja: 'Renuncia voluntaria',
    });
  });

  it('throws when Express rejects an employee deletion (e.g. missing reason)', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ mensaje: 'El motivo es obligatorio (entre 5 y 255 caracteres).' }, 400),
    );

    await expect(apiDeleteEmployee('100', 'no')).rejects.toThrow('El motivo es obligatorio');
  });

  it('sends the reason only when deactivating an employee', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(jsonResponse({ numeroEmpleado: '100', estado: 'INACTIVO' }))
      .mockResolvedValueOnce(jsonResponse({ numeroEmpleado: '100', estado: 'ACTIVO' }));

    await apiToggleEmployeeStatus('100', 'INACTIVO', 'Licencia sin goce');
    expect(lastRequest().body).toEqual({ estado: 'INACTIVO', motivo: 'Licencia sin goce' });

    await apiToggleEmployeeStatus('100', 'ACTIVO');
    expect(lastRequest().body).toEqual({ estado: 'ACTIVO' });
  });

  it('maps logical-deletion data and leaves it empty for active employees', () => {
    expect(mapBackendEmployee({ numeroEmpleado: '1', estado: 'ACTIVO' })).toMatchObject({
      fechaBaja: null,
      motivoBaja: null,
    });
  });
  describe('admin session (P1.14)', () => {
    function listen(type: string) {
      const events: Array<unknown> = [];
      const handler = (event: Event) => events.push((event as CustomEvent).detail ?? true);
      adminSessionEvents.addEventListener(type, handler);
      return { events, stop: () => adminSessionEvents.removeEventListener(type, handler) };
    }

    it('maps the database profile returned by /api/admin/me', async () => {
      setStoredToken('jwt-token');
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse({
          admin: {
            id: 'a1',
            username: 'admin',
            nombre: 'Administrador General',
            email: null,
            rol: 'SUPERADMIN',
            activo: true,
            debeCambiarPassword: true,
            ultimoAcceso: '2026-11-30T15:00:00.000Z',
            updatedAt: '2026-11-30T15:00:00.000Z',
          },
        }),
      );

      await expect(apiGetAdminMe()).resolves.toEqual({
        id: 'a1',
        username: 'admin',
        nombre: 'Administrador General',
        email: '',
        rol: 'SUPERADMIN',
        activo: true,
        mustChangePassword: true,
        ultimoAcceso: '2026-11-30T15:00:00.000Z',
        updatedAt: '2026-11-30T15:00:00.000Z',
      });
    });

    it('drops the token and announces an expired session on any 401 with a token', async () => {
      setStoredToken('jwt-token');
      const expired = listen(ADMIN_SESSION_EXPIRED);
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse({ mensaje: 'Sesión no válida: la cuenta no existe o está desactivada.' }, 401),
      );

      await expect(apiGetEmployees()).rejects.toBeInstanceOf(ApiError);

      expect(getStoredToken()).toBeNull();
      expect(expired.events).toEqual(['Sesión no válida: la cuenta no existe o está desactivada.']);
      expired.stop();
    });

    it('does not treat wrong credentials on login, or kiosk calls without token, as an expired session', async () => {
      const expired = listen(ADMIN_SESSION_EXPIRED);
      vi.mocked(fetch)
        .mockResolvedValueOnce(jsonResponse({ mensaje: 'Usuario o contraseña incorrectos.' }, 401))
        .mockResolvedValueOnce(jsonResponse({ mensaje: 'No autenticado.' }, 401));

      setStoredToken('old-token');
      await apiLogin('admin', 'mala');
      removeTokenForKiosk();
      await apiGetEmployees().catch(() => undefined);

      expect(expired.events).toEqual([]);
      expired.stop();
    });

    it('announces a pending password change on 403 DEBE_CAMBIAR_PASSWORD', async () => {
      setStoredToken('jwt-token');
      const required = listen(ADMIN_PASSWORD_CHANGE_REQUIRED);
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse(
          { mensaje: 'Debe cambiar su contraseña temporal antes de continuar.', codigo: 'DEBE_CAMBIAR_PASSWORD' },
          403,
        ),
      );

      await expect(apiGetEmployees()).rejects.toThrow('Debe cambiar su contraseña temporal');
      expect(required.events).toHaveLength(1);
      expect(getStoredToken()).toBe('jwt-token');
      required.stop();
    });

    it('requests a temporary password for another admin and returns it once', async () => {
      setStoredToken('jwt-token');
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse({ mensaje: 'ok', username: 'operador1', passwordTemporal: 'Kp7#xMq2aRt9' }),
      );

      await expect(apiResetAdminPassword('b2')).resolves.toEqual({
        mensaje: 'ok',
        username: 'operador1',
        passwordTemporal: 'Kp7#xMq2aRt9',
      });
      expect(lastRequest()).toMatchObject({
        url: '/api/admin/usuarios/b2/restablecer-password',
        method: 'POST',
      });
    });

    it('surfaces permission errors when listing admins without SUPERADMIN', async () => {
      setStoredToken('jwt-token');
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse({ mensaje: 'No tiene permisos para realizar esta acción.' }, 403),
      );

      await expect(apiListAdmins()).rejects.toMatchObject({ status: 403 });
    });
  });
  it('updates an admin email through PATCH /api/admin/usuarios/:id/email', async () => {
    setStoredToken('jwt-token');
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ id: 'b2', username: 'Jonathan', email: 'jonathan@carga-aerea.com', rol: 'ADMIN' }),
    );

    await expect(apiUpdateAdminEmail('b2', 'jonathan@carga-aerea.com')).resolves.toMatchObject({
      email: 'jonathan@carga-aerea.com',
    });
    expect(lastRequest()).toEqual({
      url: '/api/admin/usuarios/b2/email',
      method: 'PATCH',
      body: { email: 'jonathan@carga-aerea.com' },
    });
  });

  it('surfaces the domain rule enforced by Express', async () => {
    setStoredToken('jwt-token');
    vi.mocked(fetch).mockResolvedValueOnce(
      jsonResponse({ mensaje: 'El correo del administrador debe pertenecer al dominio @carga-aerea.com.' }, 400),
    );

    await expect(apiUpdateAdminEmail('b2', 'jonathan@gmail.com')).rejects.toThrow('@carga-aerea.com');
  });

  describe('kiosk marking bound to facial recognition', () => {
    const photo = 'data:image/jpeg;base64,/9j/4AAQ';

    it('sends only the photo, without any admin token or employee number', async () => {
      setStoredToken('admin-jwt-del-mismo-navegador');
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse(
          {
            resultado: 'REGISTRADO',
            tipo: 'ENTRADA',
            estatusPuntualidad: 'RETARDO',
            minutosRetardo: 7,
            siguiente: 'SALIDA_A_COMER',
            asistencia: { id: 'a-1' },
            fecha: '2026-11-30',
            hora: '09:07:00',
            timestamp: '2026-11-30T15:07:00.000Z',
            empleado: { numeroEmpleado: '00123', nombreCompleto: 'Ana López', estado: 'ACTIVO', sede: { id: 's', nombre: 'Terminal A' } },
            asistenciasHoy: [{ id: 'a-1', tipo: 'ENTRADA', estatusPuntualidad: 'RETARDO', minutosRetardo: 7, fecha: '2026-11-30', hora: '09:07:00' }],
          },
          201,
        ),
      );

      const result = await apiMarkAttendanceByFace(photo);

      const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
      expect(url).toBe('/api/asistencias');
      expect(new Headers(init?.headers).get('Authorization')).toBeNull();
      expect(JSON.parse(String(init?.body))).toEqual({ fotoBase64: photo });
      expect(result).toMatchObject({
        status: 'REGISTRADO',
        employee: { employeeNumber: '00123', fullName: 'Ana López', sede: 'Terminal A' },
        record: { id: 'a-1', eventType: 'ENTRADA', lateMinutes: 7, date: '2026-11-30' },
        nextEvent: 'SALIDA_A_COMER',
      });
      if (result.status === 'REGISTRADO') {
        expect(result.dailyLogs[0]).toMatchObject({ employeeNumber: '00123', lateMinutes: 7 });
      }
    });

    it('maps inactive, completed day and unrecognized responses', async () => {
      const empleado = { numeroEmpleado: '7', nombreCompleto: 'Luis Pérez', estado: 'INACTIVO' };
      vi.mocked(fetch)
        .mockResolvedValueOnce(jsonResponse({ resultado: 'INACTIVO', empleado, mensaje: 'Inactivo.' }, 403))
        .mockResolvedValueOnce(
          jsonResponse({ resultado: 'JORNADA_COMPLETADA', empleado: { ...empleado, estado: 'ACTIVO' }, asistenciasHoy: [] }, 409),
        )
        .mockResolvedValueOnce(jsonResponse({ resultado: 'NO_RECONOCIDO', mensaje: 'No se reconoció el rostro.' }, 422))
        .mockResolvedValueOnce(jsonResponse({ mensaje: 'Error interno.' }, 500));

      await expect(apiMarkAttendanceByFace(photo)).resolves.toMatchObject({ status: 'INACTIVO', employee: { fullName: 'Luis Pérez' } });
      await expect(apiMarkAttendanceByFace(photo)).resolves.toMatchObject({ status: 'JORNADA_COMPLETADA' });
      await expect(apiMarkAttendanceByFace(photo)).resolves.toEqual({
        status: 'NO_RECONOCIDO',
        message: 'No se reconoció el rostro.',
        employee: null,
      });
      await expect(apiMarkAttendanceByFace(photo)).resolves.toMatchObject({ status: 'ERROR', message: 'Error interno.' });
    });
  });

  describe('facial enrollment authorization', () => {
    it('requests a short-lived token with the admin session', async () => {
      setStoredToken('admin-jwt');
      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ token: 'enrol-jwt', expiraEn: 1_800_000_000_000 }, 201));

      await expect(apiCreateEnrollmentAuthorization('00123')).resolves.toEqual({
        token: 'enrol-jwt',
        expiraEn: 1_800_000_000_000,
      });
      const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
      expect(url).toBe('/api/biometria/enrolamientos');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer admin-jwt');
    });

    it('uses the enrollment token (not the admin session) in the kiosk', async () => {
      setStoredToken('admin-jwt');
      vi.mocked(fetch)
        .mockResolvedValueOnce(
          jsonResponse({
            empleado: { numeroEmpleado: '00123', nombreCompleto: 'Ana López', estado: 'ACTIVO' },
            expiraEn: 1,
            capturasDisponibles: 3,
          }),
        )
        .mockResolvedValueOnce(jsonResponse({ capturasRestantes: 2 }, 201));

      const session = await apiGetEnrollmentSession('enrol-jwt');
      expect(session).toMatchObject({ employee: { employeeNumber: '00123' }, capturasDisponibles: 3 });
      expect(new Headers(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.headers).get('Authorization')).toBe('Bearer enrol-jwt');

      await expect(apiUploadEnrollmentCapture('enrol-jwt', 'data:image/jpeg;base64,/9j/4AAQ')).resolves.toEqual({
        capturasRestantes: 2,
      });
      const [url, init] = vi.mocked(fetch).mock.calls.at(-1)!;
      expect(url).toBe('/api/biometria/enrolamiento/fotos');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer enrol-jwt');
    });

    it('an expired enrollment token does not close the admin session', async () => {
      setStoredToken('admin-jwt');
      const expired: unknown[] = [];
      const handler = () => expired.push(true);
      adminSessionEvents.addEventListener(ADMIN_SESSION_EXPIRED, handler);
      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ mensaje: 'La autorización expiró.' }, 401));

      await expect(apiGetEnrollmentSession('enrol-jwt')).rejects.toThrow('La autorización expiró.');
      expect(expired).toEqual([]);
      expect(getStoredToken()).toBe('admin-jwt');
      adminSessionEvents.removeEventListener(ADMIN_SESSION_EXPIRED, handler);
    });
  });
});
