import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./apiClient')>();
  return {
    ...actual,
    apiCreateEmployee: vi.fn(),
    apiDeleteEmployee: vi.fn(),
    apiRegisterAdmin: vi.fn(),
    apiGetEmployees: vi.fn(),
    apiLogin: vi.fn(),
    apiToggleEmployeeStatus: vi.fn(),
    apiUpdateAdminPassword: vi.fn(),
    apiUpdateEmployee: vi.fn(),
  };
});

import {
  ApiError,
  apiCreateEmployee,
  apiDeleteEmployee,
  apiGetEmployees,
  apiLogin,
  apiRegisterAdmin,
  apiToggleEmployeeStatus,
  apiUpdateAdminPassword,
  apiUpdateEmployee,
} from './apiClient';
import {
  authenticateAdmin,
  deleteEmployee,
  clearAdminBrowserData,
  getAdminUser,
  registerAdminUser,
  updateAdminPassword,
  saveEmployee,
  purgeLegacyBrowserData,
  syncEmployeesFromBackend,
  toggleEmployeeStatus,
} from './mockStorageService';

const storage = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
};
const employeesKey = 'cargo_employees_v1';

describe('admin services and browser storage', () => {
  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', localStorageMock);
    // El padrón vive en sessionStorage; se comparte el mismo mapa para las aserciones
    vi.stubGlobal('sessionStorage', localStorageMock);
    vi.mocked(apiCreateEmployee).mockReset();
    vi.mocked(apiRegisterAdmin).mockReset();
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

  describe('no credentials or sensitive data in the browser', () => {
    it('never stores a password hash after login or password change', async () => {
      vi.mocked(apiLogin).mockResolvedValue({
        ok: true,
        status: 200,
        data: { token: 'jwt', id: 'a1', usuario: 'admin', email: 'admin@carga-aerea.com' },
      });
      await authenticateAdmin('admin', 'Secreta#2026');
      vi.mocked(apiUpdateAdminPassword).mockResolvedValue({ ok: true, status: 200, data: {} });
      await updateAdminPassword('Nueva#Clave2026', 'Secreta#2026');

      const stored = storage.get('cargo_admin_user_v1') ?? '';
      expect(stored).not.toContain('passwordHash');
      expect(stored).not.toContain('Secreta');
      expect(stored).not.toContain('Nueva#Clave');
    });

    it('purges legacy hashes, attendance and roster caches left by older versions', () => {
      storage.set(
        'cargo_admin_user_v1',
        JSON.stringify({ id: 'a1', username: 'admin', email: '', passwordHash: 'h1:deadbeef', mustChangePassword: false }),
      );
      storage.set('cargo_attendance_v1', '[{"employeeNumber":"100"}]');
      storage.set('cargo_employees_v1', '[{"employeeNumber":"100"}]');

      purgeLegacyBrowserData();

      expect(storage.get('cargo_admin_user_v1')).not.toContain('passwordHash');
      expect(JSON.parse(storage.get('cargo_admin_user_v1') || '{}').username).toBe('admin');
      expect(storage.has('cargo_attendance_v1')).toBe(false);
      expect(storage.has('cargo_employees_v1')).toBe(false);
    });

    it('removes a legacy demo profile without username', () => {
      storage.set('cargo_admin_user_v1', JSON.stringify({ passwordHash: 'h1:x' }));
      purgeLegacyBrowserData();
      expect(storage.has('cargo_admin_user_v1')).toBe(false);
    });

    it('clears the admin profile and roster on logout', () => {
      storage.set('cargo_admin_user_v1', JSON.stringify({ username: 'admin' }));
      storage.set(employeesKey, '[]');
      clearAdminBrowserData();
      expect(storage.has('cargo_admin_user_v1')).toBe(false);
      expect(storage.has(employeesKey)).toBe(false);
    });

    it('does not invent a demo admin when nothing is stored', () => {
      expect(getAdminUser()).toMatchObject({ username: '', email: '' });
    });
  });

  describe('admin registration depends only on the backend', () => {
    const input = {
      username: 'operador2',
      email: 'operador2@carga-aerea.com',
      password: 'Operador#2026',
      authorizationCode: 'codigo-que-solo-conoce-el-servidor',
    };

    it('sends the code to Express and stores nothing locally', async () => {
      vi.mocked(apiRegisterAdmin).mockResolvedValue({
        ok: true,
        status: 201,
        data: { id: 'b2', username: 'operador2', rol: 'ADMIN', email: 'operador2@carga-aerea.com' },
      });

      await expect(registerAdminUser(input)).resolves.toMatchObject({ ok: true, user: { username: 'operador2' } });
      expect(apiRegisterAdmin).toHaveBeenCalledWith({
        usuario: 'operador2',
        password: 'Operador#2026',
        authorizationCode: 'codigo-que-solo-conoce-el-servidor',
        email: 'operador2@carga-aerea.com',
      });
      expect(storage.size).toBe(0);
    });

    it('returns the server rejection (invalid code or disabled registration)', async () => {
      vi.mocked(apiRegisterAdmin).mockResolvedValue({
        ok: false,
        status: 403,
        error: 'Código de autorización inválido.',
      });
      await expect(registerAdminUser(input)).resolves.toEqual({
        ok: false,
        error: 'Código de autorización inválido.',
      });
      expect(storage.size).toBe(0);
    });
  });
});
