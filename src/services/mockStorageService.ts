import type {
  AdminUser,
  AttendanceFilter,
  AttendanceRecord,
  Employee,
  EventType,
  PunctualityStatus,
} from '../types';

const EMPLOYEES_KEY = 'cargo_employees_v1';
const ATTENDANCE_KEY = 'cargo_attendance_v1';
const ADMIN_USER_KEY = 'cargo_admin_user_v1';

export const AUTHORIZATION_CODE = 'CARGA-AEREA-2026';

export const OFFICIAL_SCHEDULE: Record<
  EventType,
  { time: string; toleranceMinutes: number }
> = {
  ENTRADA: { time: '09:00', toleranceMinutes: 15 },
  'SALIDA A COMIDA': { time: '15:00', toleranceMinutes: 0 },
  'REGRESO DE COMIDA': { time: '16:00', toleranceMinutes: 15 },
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
  localStorage.setItem(ADMIN_USER_KEY, JSON.stringify(user));
}

export function getAdminUser(): AdminUser {
  return readAdminUser();
}

export function authenticateAdmin(
  identifier: string,
  password: string,
): AdminUser | null {
  const user = readAdminUser();
  const id = identifier.trim().toLowerCase();
  const matchesIdentity =
    user.username.toLowerCase() === id || user.email.toLowerCase() === id;
  if (!matchesIdentity || user.passwordHash !== hashPassword(password)) {
    return null;
  }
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

export function registerAdminUser(
  input: AdminRegistrationInput,
): AdminRegistrationResult {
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

export function updateAdminPassword(newPassword: string): AdminUser {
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
  'SALIDA A COMIDA',
  'REGRESO DE COMIDA',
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
    return Array.isArray(parsed) ? parsed : [...SEED_EMPLOYEES];
  } catch {
    return [...SEED_EMPLOYEES];
  }
}

function writeEmployees(employees: Employee[]): void {
  localStorage.setItem(EMPLOYEES_KEY, JSON.stringify(employees));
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
  localStorage.setItem(ATTENDANCE_KEY, JSON.stringify(records));
}

export function getEmployees(): Employee[] {
  return readEmployees();
}

export function getEmployeeByNumber(empNum: string): Employee | undefined {
  const clean = empNum.trim();
  return readEmployees().find((e) => e.employeeNumber === clean);
}

export function saveEmployee(employee: Employee): Employee {
  const employees = readEmployees();
  const index = employees.findIndex(
    (e) => e.employeeNumber === employee.employeeNumber,
  );
  if (index >= 0) {
    employees[index] = {
      ...employees[index],
      fullName: employee.fullName,
      sede: employee.sede,
      area: employee.area,
      status: employee.status,
      referencePhotoUrl:
        employee.referencePhotoUrl ?? employees[index].referencePhotoUrl,
    };
    writeEmployees(employees);
    return employees[index];
  }
  const created: Employee = {
    ...employee,
    id: `emp-${employee.employeeNumber}-${Date.now()}`,
    registeredAt: new Date().toISOString(),
  };
  employees.push(created);
  writeEmployees(employees);
  return created;
}

export function toggleEmployeeStatus(empNum: string): Employee | undefined {
  const employees = readEmployees();
  const index = employees.findIndex((e) => e.employeeNumber === empNum);
  if (index < 0) return undefined;
  employees[index] = {
    ...employees[index],
    status: employees[index].status === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO',
  };
  writeEmployees(employees);
  return employees[index];
}

export function deleteEmployee(empNum: string): boolean {
  const employees = readEmployees();
  const next = employees.filter((e) => e.employeeNumber !== empNum);
  if (next.length === employees.length) return false;
  writeEmployees(next);
  return true;
}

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

export function addAttendanceRecord(record: AttendanceRecord): void {
  const records = readAttendance();
  records.push(record);
  writeAttendance(records);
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
    } else {
      employees.push({
        id: `emp-${incoming.employeeNumber}-${Date.now()}-${created}`,
        employeeNumber: incoming.employeeNumber,
        fullName: incoming.fullName ?? 'Sin nombre',
        sede: incoming.sede ?? 'Sede Central',
        area: incoming.area ?? 'Sin área',
        status: incoming.status ?? 'ACTIVO',
        registeredAt: new Date().toISOString(),
        referencePhotoUrl: incoming.referencePhotoUrl,
      });
      created++;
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
