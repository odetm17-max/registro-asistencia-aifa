import type {
  AdminUser,
  AttendanceFilter,
  AttendanceRecord,
  Employee,
  EventType,
  PunctualityStatus,
} from '../types';
import {
  ApiError,
  apiAddAttendanceRecord,
  apiCreateEmployee,
  apiDeleteEmployee,
  apiGetActiveEmployees,
  apiGetAttendanceRecords,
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

export const OFFICIAL_SCHEDULE: Record<
  EventType,
  { time: string; toleranceMinutes: number }
> = {
  ENTRADA: { time: '09:00', toleranceMinutes: 15 },
  SALIDA_A_COMER: { time: '15:00', toleranceMinutes: 0 },
  REGRESO_DE_COMIDA: { time: '16:00', toleranceMinutes: 15 },
  SALIDA: { time: '18:00', toleranceMinutes: 0 },
};

export interface PunctualityResult {
  status: PunctualityStatus;
  lateMinutes: number;
}

export function evaluatePunctuality(
  eventType: EventType,
  timeStr: string,
): PunctualityResult {
  const schedule = OFFICIAL_SCHEDULE[eventType];
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr);
  if (!match || schedule.toleranceMinutes === 0) {
    return { status: 'EN HORARIO', lateMinutes: 0 };
  }

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  const [scheduledHours, scheduledMinutes] = schedule.time.split(':').map(Number);
  const actualSeconds = hours * 3600 + minutes * 60 + seconds;
  const scheduledSeconds = scheduledHours * 3600 + scheduledMinutes * 60;
  const limitSeconds = scheduledSeconds + schedule.toleranceMinutes * 60;

  if (actualSeconds <= limitSeconds) {
    return { status: 'A TIEMPO', lateMinutes: 0 };
  }

  return {
    status: 'RETARDO',
    lateMinutes: Math.floor((actualSeconds - scheduledSeconds) / 60),
  };
}

function withPunctuality(record: AttendanceRecord): AttendanceRecord {
  if (
    record.punctualityStatus &&
    typeof record.lateMinutes === 'number' &&
    Number.isFinite(record.lateMinutes)
  ) {
    return record;
  }
  return { ...record, ...evaluatePunctuality(record.eventType, record.time) };
}

function toBackendEmployeeUpdate(employee: Employee) {
  return {
    nombreCompleto: employee.fullName,
    sedeId: employee.sedeId ?? null,
    areaId: employee.areaId ?? null,
    turnoId: employee.turnoId ?? null,
    estado: employee.status,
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

  const username = res.data.usuario || cleanId;
  const user: AdminUser = {
    id: `admin-${username}`,
    username,
    email: `${username}@carga-aerea.com`,
    passwordHash: hashPassword(password),
    mustChangePassword: false,
    updatedAt: new Date().toISOString(),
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
  const email = input.email.trim().toLowerCase();
  if (!username || !email || !input.password) {
    return { ok: false, error: 'Completa todos los campos obligatorios.' };
  }

  // 1. Intentar registrar en el backend Express + Postgres
  try {
    const res = await apiRegisterAdmin({
      usuario: username,
      password: input.password,
      authorizationCode: input.authorizationCode,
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

export function requestPasswordRecovery(
  email: string,
): { user: AdminUser; tempPassword: string } | null {
  const user = readAdminUser();
  if (user.email.toLowerCase() !== email.trim().toLowerCase()) return null;
  const tempPassword = `Temp#${1000 + Math.floor(Math.random() * 9000)}!`;
  const updated: AdminUser = {
    ...user,
    passwordHash: hashPassword(tempPassword),
    mustChangePassword: true,
    updatedAt: new Date().toISOString(),
  };
  writeAdminUser(updated);
  return { user: updated, tempPassword };
}

export function verifyAdminPassword(password: string): boolean {
  return readAdminUser().passwordHash === hashPassword(password);
}

export async function updateAdminPassword(newPassword: string, currentPassword?: string): Promise<AdminUser> {
  // Intentar actualizar en backend si tenemos la contraseña actual
  if (currentPassword) {
    try {
      await apiUpdateAdminPassword(currentPassword, newPassword);
    } catch {
      // Ignorar si el backend no está disponible
    }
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

const SEED_EMPLOYEES: Employee[] = [
  {
    id: 'emp-12345',
    employeeNumber: '12345',
    fullName: 'Empleado de Prueba',
    sede: 'Sede Central',
    area: 'Área de Prueba',
    status: 'ACTIVO',
    registeredAt: new Date('2026-01-05T09:00:00').toISOString(),
  },
  {
    id: 'emp-99999',
    employeeNumber: '99999',
    fullName: 'Empleado Inactivo',
    sede: 'Sede Central',
    area: 'Área de Prueba',
    status: 'INACTIVO',
    registeredAt: new Date('2026-01-05T09:05:00').toISOString(),
  },
];

function readEmployees(): Employee[] {
  try {
    const raw = localStorage.getItem(EMPLOYEES_KEY);
    if (!raw) {
      localStorage.setItem(EMPLOYEES_KEY, JSON.stringify(SEED_EMPLOYEES));
      return [...SEED_EMPLOYEES];
    }
    const parsed = JSON.parse(raw) as Employee[];
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : [...SEED_EMPLOYEES];
  } catch {
    return [...SEED_EMPLOYEES];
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

export async function syncEmployeesFromBackend(): Promise<Employee[]> {
  try {
    const serverEmps = await apiGetEmployees();
    if (serverEmps.length > 0) {
      writeEmployees(serverEmps);
      return serverEmps;
    }
  } catch {
    // Mantener caché local
  }
  return readEmployees();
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

export async function fetchDailyLogsFromBackend(
  empNum: string,
  dateStr: string,
): Promise<{ records: AttendanceRecord[]; nextEvent: EventType | null }> {
  const response = await apiGetDailyLogs(empNum);
  const serverRecords = response.asistencias.filter(
    (record) =>
      record.employeeNumber === empNum && record.date === dateStr,
  );
  const current = readAttendance();
  const updated = current.filter(
    (record) =>
      record.employeeNumber !== empNum || record.date !== dateStr,
  );
  writeAttendance([...updated, ...serverRecords]);
  return { records: serverRecords, nextEvent: response.siguiente };
}

export async function syncAttendanceRecordsFromBackend(filters?: AttendanceFilter): Promise<AttendanceRecord[]> {
  try {
    const serverRecords = await apiGetAttendanceRecords(filters);
    if (serverRecords.length > 0) {
      // Actualizar caché
      const current = readAttendance();
      const byId = new Map(current.map((r) => [r.id, r]));
      for (const rec of serverRecords) {
        byId.set(rec.id, rec);
      }
      const updated = Array.from(byId.values());
      writeAttendance(updated);
      return serverRecords;
    }
  } catch {
    // Mantener
  }
  return getAttendanceRecords(filters);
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
      referencePhotoUrl:
        employee.referencePhotoUrl ?? employees[index].referencePhotoUrl,
    };

    try {
      await apiUpdateEmployee(
        employee.employeeNumber,
        toBackendEmployeeUpdate(employee),
      );
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) {
        throw error;
      }

      const backendEmployee = await apiCreateEmployee({
        numeroEmpleado: updatedEmployee.employeeNumber,
        ...toBackendEmployeeUpdate(updatedEmployee),
      });
      if (!backendEmployee) {
        throw new Error('El servidor no confirmó el alta del empleado.');
      }
    }

    employees[index] = updatedEmployee;
    resultEmp = updatedEmployee;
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

    employees.push(created);
    resultEmp = created;
    writeEmployees(employees);
  }

  return resultEmp;
}

export async function toggleEmployeeStatus(empNum: string): Promise<Employee | undefined> {
  const employees = readEmployees();
  const index = employees.findIndex((e) => e.employeeNumber === empNum);
  if (index < 0) return undefined;

  const nextStatus = employees[index].status === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO';
  employees[index] = {
    ...employees[index],
    status: nextStatus,
  };
  writeEmployees(employees);

  // Enviar PATCH al backend
  void apiToggleEmployeeStatus(empNum, nextStatus).catch(() => undefined);

  return employees[index];
}

export async function deleteEmployee(empNum: string): Promise<boolean> {
  const employees = readEmployees();
  const next = employees.filter((e) => e.employeeNumber !== empNum);
  if (next.length === employees.length) return false;
  writeEmployees(next);

  // Enviar DELETE al backend
  void apiDeleteEmployee(empNum).catch(() => undefined);

  return true;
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

export async function addAttendanceRecord(
  record: AttendanceRecord,
): Promise<AttendanceRecord> {
  const backendResult = await apiAddAttendanceRecord({
    numeroEmpleado: record.employeeNumber,
    tipo: record.eventType,
    fotoBase64: record.photoUrl,
  });
  const savedRecord: AttendanceRecord = {
    ...record,
    id: String(backendResult?.asistencia?.id || record.id),
    timestamp: backendResult?.timestamp
      ? new Date(backendResult.timestamp).getTime()
      : record.timestamp,
  };
  const records = readAttendance().filter(
    (existing) =>
      existing.id !== savedRecord.id ||
      existing.employeeNumber !== savedRecord.employeeNumber ||
      existing.date !== savedRecord.date,
  );
  writeAttendance([...records, savedRecord]);
  return savedRecord;
}

export function getAttendanceRecords(
  filters?: AttendanceFilter,
): AttendanceRecord[] {
  let records = readAttendance();
  if (!filters) return records.sort((a, b) => b.timestamp - a.timestamp);

  const employeesByNumber = new Map(
    readEmployees().map((e) => [e.employeeNumber, e]),
  );

  records = records.filter((r) => {
    const employee = employeesByNumber.get(r.employeeNumber);
    if (filters.dateExact && r.date !== filters.dateExact) return false;
    if (filters.dateFrom && r.date < filters.dateFrom) return false;
    if (filters.dateTo && r.date > filters.dateTo) return false;
    if (filters.month && !r.date.startsWith(filters.month)) return false;
    if (filters.sede && employee?.sede !== filters.sede) return false;
    if (filters.area && employee?.area !== filters.area) return false;
    if (
      filters.eventType &&
      filters.eventType !== 'TODOS' &&
      r.eventType !== filters.eventType
    )
      return false;
    if (filters.searchQuery) {
      const q = filters.searchQuery.trim().toLowerCase();
      const haystack = `${r.employeeName} ${r.employeeNumber}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });

  return records.sort((a, b) => b.timestamp - a.timestamp);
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
