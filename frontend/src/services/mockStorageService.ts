import {
  normalizePunctualityStatus,
  type AdminUser,
  type AttendanceRecord,
  type Employee,
  type EventType,
} from '../types';
import { normalizeAdminEmail, validateAdminEmail } from '../utils/adminValidation';
import {
  ApiError,
  type EmployeeDeletionResult,
  mapBackendAttendanceRecord,
  toFrontendEventType,
  apiAddAttendanceRecord,
  apiCreateEmployee,
  apiDeleteEmployee,
  apiGetActiveEmployees,
  apiGetAdminMe,
  mapAdminProfile,
  apiGetDailyLogs,
  apiGetEmployees,
  apiGetEmployeeByNumber,
  apiLogin,
  apiRegisterAdmin,
  apiToggleEmployeeStatus,
  apiUpdateAdminPassword,
  apiUpdateEmployee,
} from './apiClient';

const EMPLOYEES_KEY = 'cargo_employees_v1';
const ATTENDANCE_KEY = 'cargo_attendance_v1';
const ADMIN_USER_KEY = 'cargo_admin_user_v1';

export const AUTHORIZATION_CODE = 'CARGA-AEREA-2026';

/**
 * La puntualidad la calcula Express contra el turno real del empleado (cat_turnos).
 * El caché solo normaliza valores históricos ('A TIEMPO', 'EN HORARIO'...) al enum
 * de PostgreSQL; nunca la recalcula con un horario fijo del navegador.
 */
function withPunctuality(record: AttendanceRecord): AttendanceRecord {
  return {
    ...record,
    punctualityStatus: normalizePunctualityStatus(record.punctualityStatus),
  };
}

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

export function hashPassword(password: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < password.length; i++) {
    const ch = password.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `h1:${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

const SEED_ADMIN: AdminUser = {
  id: 'admin-001',
  username: 'admin',
  email: 'admin@carga-aerea.com',
  passwordHash: hashPassword('cargo2026'),
  mustChangePassword: false,
  updatedAt: new Date('2026-01-05T09:00:00').toISOString(),
};

function readAdminUser(): AdminUser {
  try {
    const raw = localStorage.getItem(ADMIN_USER_KEY);
    if (!raw) {
      localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(SEED_ADMIN));
      return { ...SEED_ADMIN };
    }
    const parsed = JSON.parse(raw) as AdminUser;
    return parsed.username ? parsed : { ...SEED_ADMIN };
  } catch {
    return { ...SEED_ADMIN };
  }
}

function writeAdminUser(user: AdminUser): void {
  try {
    localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(user));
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

  // Perfil real de PostgreSQL (email, rol, cambio obligatorio, último acceso).
  // El hash local se retira en el Bloque 2.
  const user: AdminUser = {
    ...mapAdminProfile({ ...res.data, username: res.data.usuario || cleanId }),
    passwordHash: hashPassword(password),
  };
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

export async function registerAdminUser(
  input: AdminRegistrationInput,
): Promise<AdminRegistrationResult> {
  if (input.authorizationCode.trim() !== AUTHORIZATION_CODE) {
    return {
      ok: false,
      error: 'Código Identificador de Autorización inválido. No se permitió el alta.',
    };
  }

  const username = input.username.trim();
  const email = normalizeAdminEmail(input.email);
  if (!username || !email || !input.password) {
    return { ok: false, error: 'Completa todos los campos obligatorios.' };
  }
  const emailError = validateAdminEmail(email);
  if (emailError) return { ok: false, error: emailError };

  // 1. Intentar registrar en el backend Express + Postgres
  try {
    const res = await apiRegisterAdmin({
      usuario: username,
      password: input.password,
      authorizationCode: input.authorizationCode,
      email: email || undefined,
    });
    if (!res.ok) {
      return { ok: false, error: res.error || 'Error al registrar administrador en el servidor.' };
    }
  } catch {
    // Continuar con registro local
  }

  const current = readAdminUser();
  if (
    current.username.toLowerCase() === username.toLowerCase() ||
    current.email.toLowerCase() === email
  ) {
    return { ok: false, error: 'El usuario o correo ya se encuentra registrado.' };
  }

  const user: AdminUser = {
    id: `admin-${Date.now()}`,
    username,
    email,
    passwordHash: hashPassword(input.password),
    mustChangePassword: false,
    updatedAt: new Date().toISOString(),
  };
  writeAdminUser(user);
  return { ok: true, user };
}

/** Refresca el perfil desde GET /api/admin/me (lanza ApiError, p. ej. 401). */
export async function syncAdminProfileFromBackend(): Promise<AdminUser> {
  const profile = await apiGetAdminMe();
  const cached = readAdminUser();
  const user: AdminUser = {
    ...profile,
    // Conservado hasta el Bloque 2 (se eliminará el hash local)
    ...(cached.username === profile.username && cached.passwordHash
      ? { passwordHash: cached.passwordHash }
      : {}),
  };
  writeAdminUser(user);
  return user;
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

  const user = readAdminUser();
  const updated: AdminUser = {
    ...user,
    passwordHash: hashPassword(newPassword),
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
    const raw = localStorage.getItem(EMPLOYEES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Employee[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeEmployees(employees: Employee[]): void {
  try {
    localStorage.setItem(EMPLOYEES_KEY, JSON.stringify(employees));
  } catch {
    // ignorar
  }
}

function readAttendance(): AttendanceRecord[] {
  try {
    const raw = localStorage.getItem(ATTENDANCE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AttendanceRecord[];
    return Array.isArray(parsed) ? parsed.map(withPunctuality) : [];
  } catch {
    return [];
  }
}

function writeAttendance(records: AttendanceRecord[]): void {
  try {
    localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(records));
  } catch {
    // ignorar
  }
}

// ============================================================
// SINCRONIZACIÓN AUTOMÁTICA CON EL BACKEND (REACTIVA Y SEGURA)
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

export async function syncActiveEmployeesFromBackend(): Promise<Employee[]> {
  try {
    const activeEmps = await apiGetActiveEmployees();
    if (activeEmps.length > 0) {
      // Fusionar o actualizar activos en el caché local
      const current = readEmployees();
      const byNum = new Map(current.map((e) => [e.employeeNumber, e]));
      for (const act of activeEmps) {
        byNum.set(act.employeeNumber, act);
      }
      const merged = Array.from(byNum.values());
      writeEmployees(merged);
      return activeEmps;
    }
  } catch {
    // Mantener caché local
  }
  return readEmployees().filter((e) => e.status === 'ACTIVO');
}

export async function syncDailyLogsFromBackend(
  empNum: string,
  dateStr: string,
): Promise<AttendanceRecord[]> {
  try {
    return (await fetchDailyLogsFromBackend(empNum, dateStr)).records;
  } catch (error) {
    console.warn(
      `[syncDailyLogsFromBackend] No se pudieron consultar los eventos de ${empNum}:`,
      error,
    );
  }
  return getDailyLogs(empNum, dateStr);
}

/**
 * Progreso del día según Express. El "hoy" lo decide el servidor
 * (America/Mexico_City), por eso no se filtra por la fecha del navegador;
 * `dateStr` solo indica qué día limpiar del caché cuando el servidor no
 * devuelve registros.
 */
export async function fetchDailyLogsFromBackend(
  empNum: string,
  dateStr: string,
): Promise<{ records: AttendanceRecord[]; nextEvent: EventType | null }> {
  const response = await apiGetDailyLogs(empNum);
  const serverRecords = response.asistencias.filter(
    (record) => record.employeeNumber === empNum,
  );
  const replacedDates = new Set([dateStr, ...serverRecords.map((r) => r.date)]);
  const current = readAttendance();
  const updated = current.filter(
    (record) =>
      record.employeeNumber !== empNum || !replacedDates.has(record.date),
  );
  writeAttendance([...updated, ...serverRecords]);
  return { records: serverRecords, nextEvent: response.siguiente };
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

export async function syncEmployeeByNumberFromBackend(
  empNum: string,
): Promise<Employee | null> {
  const clean = empNum.trim();
  const serverEmployee = await apiGetEmployeeByNumber(clean);
  if (!serverEmployee) return null;

  const employees = readEmployees();
  const index = employees.findIndex(
    (employee) => employee.employeeNumber === clean,
  );
  if (index >= 0) employees[index] = serverEmployee;
  else employees.push(serverEmployee);
  writeEmployees(employees);

  return serverEmployee;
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

// ============================================================
// MÉTODOS DE ASISTENCIA Y KIOSCO
// ============================================================

export function getDailyLogs(
  empNum: string,
  dateStr: string,
): AttendanceRecord[] {
  return readAttendance()
    .filter((r) => r.employeeNumber === empNum && r.date === dateStr)
    .sort((a, b) => a.timestamp - b.timestamp);
}

export function getNextEventType(
  empNum: string,
  dateStr: string,
): EventType | null {
  const done = new Set(getDailyLogs(empNum, dateStr).map((r) => r.eventType));
  for (const event of EVENT_SEQUENCE) {
    if (!done.has(event)) return event;
  }
  return null;
}

export interface NewAttendanceInput {
  employee: Pick<Employee, 'employeeNumber' | 'fullName' | 'sede' | 'area'>;
  eventType: EventType;
  /** Fotografía capturada (data URL). Se envía a Express; no se guarda en caché. */
  photoBase64: string;
}

export interface SavedAttendance {
  record: AttendanceRecord;
  /** Siguiente evento según Express, o null si la jornada quedó completa. */
  nextEvent: EventType | null;
}

/**
 * Registra el marcaje en Express y construye el registro con lo que el servidor
 * calculó (tipo, puntualidad contra el turno, fecha/hora del trigger en zona MX).
 */
export async function addAttendanceRecord(
  input: NewAttendanceInput,
): Promise<SavedAttendance> {
  const backendResult = await apiAddAttendanceRecord({
    numeroEmpleado: input.employee.employeeNumber,
    tipo: input.eventType,
    fotoBase64: input.photoBase64,
  });

  const id = backendResult?.asistencia?.id;
  if (!id) {
    throw new Error('Express no confirmó el identificador de la asistencia registrada.');
  }

  const record = mapBackendAttendanceRecord({
    id,
    tipo: backendResult.tipo ?? backendResult.asistencia.tipoAsistencia ?? input.eventType,
    estatusPuntualidad:
      backendResult.estatusPuntualidad ?? backendResult.asistencia.estatusPuntualidad,
    minutosRetardo:
      backendResult.minutosRetardo ?? backendResult.asistencia.minutosRetardo,
    minutosSalidaAnticipada:
      backendResult.minutosSalidaAnticipada ?? backendResult.asistencia.minutosSalidaAnticipada,
    // Prisma serializa DATE como "YYYY-MM-DDT00:00:00.000Z" y TIME como
    // "1970-01-01THH:MM:SS.000Z"; sus componentes UTC son el valor guardado.
    fecha: backendResult.fecha ?? String(backendResult.asistencia.fecha ?? '').slice(0, 10),
    hora: backendResult.hora ?? String(backendResult.asistencia.hora ?? '').slice(11, 19),
    timestamp: backendResult.timestamp ?? backendResult.asistencia.timestamp,
    fotografiaId: backendResult.fotografiaId ?? null,
    numeroEmpleado: input.employee.employeeNumber,
    nombre: input.employee.fullName,
    sede: input.employee.sede || null,
    area: input.employee.area || null,
  });

  const records = readAttendance().filter((existing) => existing.id !== record.id);
  writeAttendance([...records, record]);

  const siguiente = backendResult.siguiente;
  const nextEvent =
    !siguiente || siguiente === 'JORNADA_COMPLETADA'
      ? null
      : toFrontendEventType(String(siguiente));
  return { record, nextEvent };
}

export interface BulkImportResult {
  created: number;
  updated: number;
  employees: Employee[];
}

export function bulkImportExcel(
  importedEmployees: Partial<Employee>[],
): BulkImportResult {
  const employees = readEmployees();
  let created = 0;
  let updated = 0;

  for (const incoming of importedEmployees) {
    if (!incoming.employeeNumber) continue;
    const index = employees.findIndex(
      (e) => e.employeeNumber === incoming.employeeNumber,
    );
    if (index >= 0) {
      employees[index] = {
        ...employees[index],
        fullName: incoming.fullName ?? employees[index].fullName,
        sede: incoming.sede ?? employees[index].sede,
        area: incoming.area ?? employees[index].area,
        referencePhotoUrl:
          incoming.referencePhotoUrl ?? employees[index].referencePhotoUrl,
      };
      updated++;
      void apiUpdateEmployee(
        incoming.employeeNumber,
        toBackendEmployeeUpdate(employees[index]),
      ).catch(() => undefined);
    } else {
      const nuevo: Employee = {
        id: `emp-${incoming.employeeNumber}-${Date.now()}-${created}`,
        employeeNumber: incoming.employeeNumber,
        fullName: incoming.fullName ?? 'Sin nombre',
        sede: incoming.sede ?? 'Sede Central',
        area: incoming.area ?? 'Sin área',
        status: incoming.status ?? 'ACTIVO',
        registeredAt: new Date().toISOString(),
        referencePhotoUrl: incoming.referencePhotoUrl,
      };
      employees.push(nuevo);
      created++;
      void apiCreateEmployee({
        numeroEmpleado: nuevo.employeeNumber,
        ...toBackendEmployeeUpdate(nuevo),
      }).catch(() => undefined);
    }
  }

  writeEmployees(employees);
  return { created, updated, employees };
}

export function getSedes(): string[] {
  return [...new Set(readEmployees().map((e) => e.sede))];
}

export function getAreas(): string[] {
  return [...new Set(readEmployees().map((e) => e.area))];
}
