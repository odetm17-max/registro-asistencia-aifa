import type { AdminUser, Employee, EventType } from '../types';
import { normalizeAdminEmail, validateAdminEmail } from '../utils/adminValidation';
import {
  ApiError,
  type EmployeeDeletionResult,
  apiCreateEmployee,
  apiDeleteEmployee,
  apiGetAdminMe,
  apiGetEmployees,
  apiLogin,
  apiRegisterAdmin,
  apiToggleEmployeeStatus,
  apiUpdateAdminPassword,
  apiUpdateEmployee,
  mapAdminProfile,
} from './apiClient';

// Perfil NO secreto del admin (sin contraseñas ni hashes). El directorio de
// empleados se guarda solo durante la sesión de la pestaña (sessionStorage).
const ADMIN_USER_KEY = 'cargo_admin_user_v1';
const EMPLOYEES_KEY = 'cargo_employees_v1';
// Claves antiguas que pudieron dejar datos sensibles en el navegador
const LEGACY_LOCAL_KEYS = ['cargo_employees_v1', 'cargo_attendance_v1'];

const EMPTY_ADMIN: AdminUser = {
  id: '',
  username: '',
  email: '',
  mustChangePassword: false,
  updatedAt: '',
};

type CatalogIds = Pick<Employee, 'sedeId' | 'areaId' | 'turnoId'>;

/**
 * Solo las referencias de catálogo conocidas. `undefined` = "no cambiar"
 * (la clave no se envía y Express conserva el valor); `null` = quitar la
 * asignación de forma explícita.
 */
function definedCatalogIds(employee: CatalogIds): CatalogIds {
  const ids: CatalogIds = {};
  if (employee.sedeId !== undefined) ids.sedeId = employee.sedeId;
  if (employee.areaId !== undefined) ids.areaId = employee.areaId;
  if (employee.turnoId !== undefined) ids.turnoId = employee.turnoId;
  return ids;
}

function toBackendEmployeeUpdate(employee: Employee) {
  return {
    nombreCompleto: employee.fullName,
    ...definedCatalogIds(employee),
    estado: employee.status,
    // Express exige motivo al pasar a INACTIVO (lo guarda como motivo_baja).
    ...(employee.status === 'INACTIVO' && employee.motivoBaja
      ? { motivoBaja: employee.motivoBaja }
      : {}),
  };
}

// ============================================================
// LIMPIEZA DE DATOS SENSIBLES EN EL NAVEGADOR
// ============================================================

/** Perfil sin campos sensibles (nunca se persiste una contraseña ni su hash). */
function sanitizeAdminProfile(user: AdminUser): AdminUser {
  const safe = { ...user } as AdminUser & Record<string, unknown>;
  // Versiones anteriores guardaban aquí un hash débil de la contraseña
  delete safe.passwordHash;
  delete safe.password;
  return safe;
}

/**
 * Elimina datos de versiones anteriores: hash de contraseña del admin,
 * cachés de asistencias y del padrón en localStorage. Se ejecuta al iniciar
 * el Admin y el Kiosco.
 */
export function purgeLegacyBrowserData(): void {
  try {
    for (const key of LEGACY_LOCAL_KEYS) localStorage.removeItem(key);
    const raw = localStorage.getItem(ADMIN_USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AdminUser;
      if (!parsed?.username || 'passwordHash' in parsed) {
        if (parsed?.username) {
          localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(sanitizeAdminProfile(parsed)));
        } else {
          localStorage.removeItem(ADMIN_USER_KEY);
        }
      }
    }
  } catch {
    try {
      localStorage.removeItem(ADMIN_USER_KEY);
    } catch {
      // almacenamiento no disponible
    }
  }
  try {
    sessionStorage.removeItem('cargo_attendance_v1');
  } catch {
    // almacenamiento no disponible
  }
}

/** Al cerrar sesión: no deja perfil ni padrón en el navegador. */
export function clearAdminBrowserData(): void {
  try {
    localStorage.removeItem(ADMIN_USER_KEY);
    sessionStorage.removeItem(EMPLOYEES_KEY);
  } catch {
    // almacenamiento no disponible
  }
}

function readAdminUser(): AdminUser {
  try {
    const raw = localStorage.getItem(ADMIN_USER_KEY);
    if (!raw) return { ...EMPTY_ADMIN };
    const parsed = JSON.parse(raw) as AdminUser;
    return parsed?.username ? sanitizeAdminProfile(parsed) : { ...EMPTY_ADMIN };
  } catch {
    return { ...EMPTY_ADMIN };
  }
}

function writeAdminUser(user: AdminUser): void {
  try {
    localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(sanitizeAdminProfile(user)));
  } catch {
    // ignorar
  }
}

export function getAdminUser(): AdminUser {
  return readAdminUser();
}

/** Autenticación administrativa contra el backend Express (JWT + bcrypt). */
export async function authenticateAdmin(
  identifier: string,
  password: string,
  remember = true,
): Promise<AdminUser | null> {
  const cleanId = identifier.trim();
  const res = await apiLogin(cleanId, password, remember);
  if (!res.ok || !res.data?.token) {
    if (res.status === 401) return null;
    throw new Error(res.error || 'No se pudo completar el inicio de sesión.');
  }

  // Perfil real de PostgreSQL (email, rol, cambio obligatorio, último acceso)
  const user = mapAdminProfile({ ...res.data, username: res.data.usuario || cleanId });
  writeAdminUser(user);
  return user;
}

export interface AdminRegistrationInput {
  username: string;
  email: string;
  password: string;
  authorizationCode: string;
}

export type AdminRegistrationResult =
  | { ok: true; user: AdminUser }
  | { ok: false; error: string };

/**
 * Alta de administrador 100% en el backend: el código institucional se valida
 * SOLO en Express (no existe en el bundle) y no se guarda nada localmente.
 */
export async function registerAdminUser(
  input: AdminRegistrationInput,
): Promise<AdminRegistrationResult> {
  const username = input.username.trim();
  const email = normalizeAdminEmail(input.email);
  if (!username || !email || !input.password || !input.authorizationCode.trim()) {
    return { ok: false, error: 'Completa todos los campos obligatorios.' };
  }
  const emailError = validateAdminEmail(email);
  if (emailError) return { ok: false, error: emailError };

  const res = await apiRegisterAdmin({
    usuario: username,
    password: input.password,
    authorizationCode: input.authorizationCode.trim(),
    email,
  });
  if (!res.ok) {
    return { ok: false, error: res.error || 'No se pudo registrar al administrador.' };
  }
  return { ok: true, user: mapAdminProfile({ ...res.data, username: res.data?.username ?? username }) };
}

/** Refresca el perfil desde GET /api/admin/me (lanza ApiError, p. ej. 401). */
export async function syncAdminProfileFromBackend(): Promise<AdminUser> {
  const profile = await apiGetAdminMe();
  writeAdminUser(profile);
  return profile;
}

/**
 * Cambia la contraseña en Express (incluye completar el cambio obligatorio
 * con la contraseña temporal). Si el servidor la rechaza, se lanza el error
 * real y el perfil local no cambia.
 */
export async function updateAdminPassword(
  newPassword: string,
  currentPassword: string,
): Promise<AdminUser> {
  const res = await apiUpdateAdminPassword(currentPassword, newPassword);
  if (!res.ok) {
    throw new ApiError(res.error || 'No se pudo actualizar la contraseña.', res.status);
  }
  const updated: AdminUser = {
    ...readAdminUser(),
    mustChangePassword: false,
    updatedAt: new Date().toISOString(),
  };
  writeAdminUser(updated);
  return updated;
}

export const EVENT_SEQUENCE: EventType[] = [
  'ENTRADA',
  'SALIDA_A_COMER',
  'REGRESO_DE_COMIDA',
  'SALIDA',
];

function readEmployees(): Employee[] {
  try {
    // Sin datos semilla: el directorio real vive en PostgreSQL.
    const raw = sessionStorage.getItem(EMPLOYEES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Employee[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeEmployees(employees: Employee[]): void {
  try {
    sessionStorage.setItem(EMPLOYEES_KEY, JSON.stringify(employees));
  } catch {
    // ignorar
  }
}

// ============================================================
// SINCRONIZACIÓN CON EL BACKEND
// ============================================================

/**
 * Reemplaza el caché con el directorio de Express, incluso si viene vacío.
 * Si el servidor falla se conserva el último caché (nunca datos semilla).
 */
export async function syncEmployeesFromBackend(): Promise<Employee[]> {
  try {
    const serverEmps = await apiGetEmployees();
    writeEmployees(serverEmps);
    return serverEmps;
  } catch {
    return readEmployees();
  }
}

// ============================================================
// MÉTODOS PÚBLICOS DE EMPLEADOS
// ============================================================

export function getEmployees(): Employee[] {
  return readEmployees();
}

export function getEmployeeByNumber(empNum: string): Employee | undefined {
  const clean = empNum.trim();
  return readEmployees().find((e) => e.employeeNumber === clean);
}

export async function saveEmployee(employee: Employee): Promise<Employee> {
  const employees = readEmployees();
  const index = employees.findIndex(
    (e) => e.employeeNumber === employee.employeeNumber,
  );

  let resultEmp: Employee;
  if (index >= 0) {
    const updatedEmployee: Employee = {
      ...employees[index],
      fullName: employee.fullName,
      sede: employee.sede,
      area: employee.area,
      status: employee.status,
      ...definedCatalogIds(employee),
      referencePhotoUrl:
        employee.referencePhotoUrl ?? employees[index].referencePhotoUrl,
    };

    let backendEmployee: Employee | null = null;
    try {
      backendEmployee = await apiUpdateEmployee(
        employee.employeeNumber,
        toBackendEmployeeUpdate(employee),
      );
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) {
        throw error;
      }

      backendEmployee = await apiCreateEmployee({
        numeroEmpleado: updatedEmployee.employeeNumber,
        ...toBackendEmployeeUpdate(updatedEmployee),
      });
      if (!backendEmployee) {
        throw new Error('El servidor no confirmó el alta del empleado.');
      }
    }

    // Se cachea lo que confirmó Express (IDs y nombres reales de catálogo).
    resultEmp = backendEmployee
      ? { ...backendEmployee, referencePhotoUrl: updatedEmployee.referencePhotoUrl }
      : updatedEmployee;
    employees[index] = resultEmp;
    writeEmployees(employees);
  } else {
    const created: Employee = {
      ...employee,
      id: `emp-${employee.employeeNumber}-${Date.now()}`,
      registeredAt: new Date().toISOString(),
    };
    const backendEmployee = await apiCreateEmployee({
      numeroEmpleado: created.employeeNumber,
      ...toBackendEmployeeUpdate(created),
    });
    if (!backendEmployee) {
      throw new Error('El servidor no confirmó el alta del empleado.');
    }

    resultEmp = { ...backendEmployee, referencePhotoUrl: created.referencePhotoUrl };
    employees.push(resultEmp);
    writeEmployees(employees);
  }

  return resultEmp;
}

function cacheEmployee(employee: Employee): void {
  const employees = readEmployees();
  const index = employees.findIndex((e) => e.employeeNumber === employee.employeeNumber);
  if (index >= 0) employees[index] = employee;
  else employees.push(employee);
  writeEmployees(employees);
}

/**
 * Cambia ACTIVO ↔ INACTIVO en Express y solo después actualiza el caché.
 * Desactivar exige motivo; cualquier rechazo del servidor se propaga.
 */
export async function toggleEmployeeStatus(
  empNum: string,
  motivo?: string,
): Promise<Employee | undefined> {
  const current = readEmployees().find((e) => e.employeeNumber === empNum);
  if (!current) return undefined;

  const nextStatus = current.status === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO';
  const updated = await apiToggleEmployeeStatus(
    empNum,
    nextStatus,
    nextStatus === 'INACTIVO' ? motivo : undefined,
  );
  cacheEmployee(updated);
  return updated;
}

/**
 * Elimina (sin historial) o da de baja lógica (con historial) según decida
 * Express. El caché refleja el resultado real; los errores se propagan.
 */
export async function deleteEmployee(
  empNum: string,
  motivo: string,
): Promise<EmployeeDeletionResult> {
  const result = await apiDeleteEmployee(empNum, motivo);
  if (result.tipo === 'BAJA_LOGICA' && result.empleado) {
    cacheEmployee(result.empleado);
  } else if (result.tipo === 'ELIMINADO') {
    writeEmployees(readEmployees().filter((e) => e.employeeNumber !== empNum));
  }
  return result;
}

export function getSedes(): string[] {
  return [...new Set(readEmployees().map((e) => e.sede))];
}

export function getAreas(): string[] {
  return [...new Set(readEmployees().map((e) => e.area))];
}
