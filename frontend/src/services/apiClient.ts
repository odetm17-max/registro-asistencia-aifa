import { prepareJpegPhoto } from '../utils/imageProcessing';
import {
  parsePunctualityStatus,
  type AdminUser,
  type AttendanceFilter,
  type AttendanceRecord,
  type Catalogo,
  type Employee,
  type TurnoCatalogo,
  type EventType,
} from '../types';

const API_BASE = '/api';
const TOKEN_KEY = 'cargo_jwt_token';

function apiUrl(path: string): string {
  return path.startsWith('/') ? path : `${API_BASE}/${path}`;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

// ============================================================
// CONVERSIÓN DE EVENTOS
// ============================================================

export function toFrontendEventType(tipo: string): EventType {
  // Backend v1.0 usa SALIDA_A_COMER
  switch (tipo) {
    case 'SALIDA_A_COMER':
    case 'SALIDA A COMER':
    case 'SALIDA A COMIDA':
      return 'SALIDA_A_COMER';
    case 'REGRESO_DE_COMIDA':
    case 'REGRESO DE COMIDA':
      return 'REGRESO_DE_COMIDA';
    case 'ENTRADA':
      return 'ENTRADA';
    case 'SALIDA':
      return 'SALIDA';
    default:
      return (tipo.replace(/\s+/g, '_') as EventType) || 'ENTRADA';
  }
}

export function toBackendEventType(tipo: EventType | string): string {
  // Ya está en formato correcto para el backend v1.0
  return String(tipo).replace(/\s+/g, '_');
}

// ============================================================
// GESTIÓN DE TOKENS JWT
// ============================================================

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string, remember = true): void {
  const preferredStorage = remember ? localStorage : sessionStorage;
  const otherStorage = remember ? sessionStorage : localStorage;
  try {
    otherStorage.removeItem(TOKEN_KEY);
    preferredStorage.setItem(TOKEN_KEY, token);
  } catch {
    throw new Error('No se pudo guardar la sesión administrativa en este navegador.');
  }
}

export function removeStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* ignorar */ }
}

// ============================================================
// EVENTOS DE SESIÓN ADMINISTRATIVA
// ============================================================

/**
 * Canal de eventos de sesión. Se usa un EventTarget propio (y no `window`)
 * para que funcione igual en el navegador y en las pruebas.
 *  - 'expired': Express respondió 401 a una petición con token (token vencido,
 *    cuenta desactivada o eliminada). El token ya se borró.
 *  - 'password-change-required': 403 DEBE_CAMBIAR_PASSWORD.
 */
export const adminSessionEvents = new EventTarget();
export const ADMIN_SESSION_EXPIRED = 'expired';
export const ADMIN_PASSWORD_CHANGE_REQUIRED = 'password-change-required';

const AUTH_PATHS_WITHOUT_SESSION = ['/api/admin/login', '/api/admin/registro'];

function notifyAuthFailure(path: string, status: number, body: unknown, hadToken: boolean): void {
  if (!hadToken || AUTH_PATHS_WITHOUT_SESSION.some((p) => path.startsWith(p))) return;
  if (status === 401) {
    removeStoredToken();
    const message =
      body && typeof body === 'object' && 'mensaje' in body && typeof body.mensaje === 'string'
        ? body.mensaje
        : 'Su sesión expiró.';
    adminSessionEvents.dispatchEvent(new CustomEvent(ADMIN_SESSION_EXPIRED, { detail: message }));
  } else if (
    status === 403 &&
    body &&
    typeof body === 'object' &&
    'codigo' in body &&
    body.codigo === 'DEBE_CAMBIAR_PASSWORD'
  ) {
    adminSessionEvents.dispatchEvent(new CustomEvent(ADMIN_PASSWORD_CHANGE_REQUIRED));
  }
}

// ============================================================
// CLIENTE HTTP BASE
// ============================================================

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
  /**
   * Token explícito: `null` = sin Authorization (Kiosco público); un string =
   * token de enrolamiento del Kiosco. Si se omite se usa la sesión del Admin.
   */
  authToken?: string | null;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestOptions = {},
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const { timeoutMs = 8000, headers = {}, authToken, ...rest } = options;
  const usesAdminSession = authToken === undefined;
  const token = usesAdminSession ? getStoredToken() : authToken;

  const reqHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...(headers as Record<string, string>),
  };
  if (token) reqHeaders['Authorization'] = `Bearer ${token}`;
  if (rest.body && typeof rest.body === 'string' && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = apiUrl(path);
    const response = await fetch(url, { ...rest, headers: reqHeaders, signal: controller.signal });
    clearTimeout(timer);

    const contentType = response.headers.get('content-type') || '';
    let parsedData: any = null;
    if (contentType.includes('application/json')) {
      parsedData = await response.json().catch(() => null);
    } else {
      parsedData = await response.text().catch(() => null);
    }

    if (!response.ok) {
      // Solo la sesión del Admin dispara "sesión expirada"
      notifyAuthFailure(path, response.status, parsedData, usesAdminSession && !!token);
      const errorMsg =
        (parsedData && typeof parsedData === 'object' && (parsedData.mensaje || parsedData.error)) ||
        `Error HTTP ${response.status}`;
      return { ok: false, status: response.status, error: errorMsg, data: parsedData };
    }
    return { ok: true, status: response.status, data: parsedData };
  } catch (err: any) {
    clearTimeout(timer);
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      error: isAbort ? 'Tiempo de espera agotado' : 'No se pudo conectar con el servidor',
    };
  }
}

// ============================================================
// HEALTH CHECK
// ============================================================

export async function checkBackendHealth(): Promise<boolean> {
  const res = await apiRequest('/api/health', { timeoutMs: 2000 });
  return res.ok && res.data?.ok === true;
}

// ============================================================
// MAPEO BACKEND → FRONTEND
// ============================================================

type BackendCatalogRef = {
  id?: string | null;
  nombre?: string | null;
};

function asCatalogRef(value: unknown): BackendCatalogRef | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as BackendCatalogRef;
}

function catalogLabel(value: unknown, fallback = ''): string {
  if (typeof value === 'string' && value.trim()) return value;
  const ref = asCatalogRef(value);
  return typeof ref?.nombre === 'string' && ref.nombre.trim() ? ref.nombre : fallback;
}

function catalogId(value: unknown): string | null {
  const ref = asCatalogRef(value);
  return typeof ref?.id === 'string' && ref.id.trim() ? ref.id : null;
}

export function mapBackendEmployee(b: any): Employee {
  const registeredAt = b.fechaRegistro
    ? new Date(b.fechaRegistro).toISOString()
    : new Date().toISOString();
  return {
    id: String(b.id || b.numeroEmpleado || ''),
    numeroEmpleado: String(b.numeroEmpleado || '').trim(),
    nombreCompleto: String(b.nombreCompleto || '').trim(),
    sedeId: b.sedeId || catalogId(b.sede) || null,
    areaId: b.areaId || catalogId(b.area) || null,
    turnoId: b.turnoId || catalogId(b.turno) || null,
    sede: catalogLabel(b.sede, ''),
    area: catalogLabel(b.area, ''),
    turno: catalogLabel(b.turno, '') || null,
    estado: (b.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
    fechaRegistro: registeredAt,
    registeredAt,
    referencePhotoUrl: b.referencePhotoUrl ?? '',
    fechaBaja: b.fechaBaja ? new Date(b.fechaBaja).toISOString() : null,
    motivoBaja: typeof b.motivoBaja === 'string' && b.motivoBaja ? b.motivoBaja : null,
    // Aliases de compatibilidad UI
    employeeNumber: String(b.numeroEmpleado || '').trim(),
    fullName: String(b.nombreCompleto || '').trim(),
    status: (b.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
  };
}

export function mapBackendAttendanceRecord(b: any): AttendanceRecord {
  const eventType = toFrontendEventType(b.tipo || b.tipoAsistencia || '');
  const punctuality = parsePunctualityStatus(b.estatusPuntualidad);
  // Solo se exponen valores reales: nunca un 0 sustituto cuando Express no los envía.
  const realMinutes = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  const lateMinutes = realMinutes(b.minutosRetardo ?? b.lateMinutes);
  const earlyLeaveMinutes = realMinutes(b.minutosSalidaAnticipada ?? b.earlyLeaveMinutes);
  return {
    id: String(b.id || ''),
    employeeNumber: String(b.numeroEmpleado || (b.empleado?.numeroEmpleado ?? '')),
    employeeName: String(b.nombre || (b.empleado?.nombreCompleto ?? '')),
    eventType,
    punctualityStatus: punctuality ?? 'NO_APLICA',
    ...(punctuality
      ? {}
      : {
          punctualityStatusRaw:
            b.estatusPuntualidad == null
              ? null
              : String(b.estatusPuntualidad),
        }),
    date: String(b.fecha || '').slice(0, 10),
    time: String(b.hora || '').slice(0, 8),
    timestamp: b.timestamp ? new Date(b.timestamp).getTime() : Date.now(),
    sede: catalogLabel(b.sede, '') || null,
    area: catalogLabel(b.area, '') || null,
    fotografiaId: b.fotografiaId ?? null,
    photoUrl: b.fotografiaId ? `/api/asistencias/${b.id}/fotografia` : '',
    ...(lateMinutes === undefined ? {} : { lateMinutes }),
    ...(earlyLeaveMinutes === undefined ? {} : { earlyLeaveMinutes }),
  };
}

// ============================================================
// CATÁLOGOS
// ============================================================

async function fetchCatalog(path: string, label: string): Promise<any[]> {
  const res = await apiRequest(path);
  if (res.ok && Array.isArray(res.data)) return res.data;
  throw new ApiError(res.error || `No se pudo cargar el catálogo de ${label}.`, res.status);
}

/** Formatea un TIME serializado por Prisma ("1970-01-01T09:00:00.000Z") como "09:00". */
export function catalogTimeLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = /T(\d{2}:\d{2})/.exec(value) ?? /^(\d{2}:\d{2})/.exec(value);
  return match ? match[1] : null;
}

export async function apiGetSedes(): Promise<Catalogo[]> {
  return fetchCatalog('/api/catalogos/sedes', 'sedes');
}

export async function apiGetAreas(): Promise<Catalogo[]> {
  return fetchCatalog('/api/catalogos/areas', 'áreas');
}

export async function apiGetTurnos(): Promise<TurnoCatalogo[]> {
  const turnos = await fetchCatalog('/api/catalogos/turnos', 'turnos');
  return turnos.map((t) => ({
    id: String(t.id),
    nombre: String(t.nombre ?? ''),
    horaEntrada: catalogTimeLabel(t.horaEntrada),
    horaSalida: catalogTimeLabel(t.horaSalida),
    toleranciaMinutos:
      typeof t.toleranciaMinutos === 'number' ? t.toleranciaMinutos : null,
  }));
}

// ============================================================
// AUTENTICACIÓN
// ============================================================

export async function apiLogin(usuario: string, password: string, remember = true) {
  const res = await apiRequest('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ usuario, password }),
  });
  if (res.ok && res.data?.token) setStoredToken(res.data.token, remember);
  return res;
}

/** Perfil de administrador de Express → modelo de la UI. */
export function mapAdminProfile(b: any): AdminUser {
  return {
    id: String(b?.id ?? ''),
    username: String(b?.username ?? b?.usuario ?? ''),
    nombre: typeof b?.nombre === 'string' ? b.nombre : undefined,
    email: typeof b?.email === 'string' ? b.email : '',
    rol: b?.rol === 'SUPERADMIN' ? 'SUPERADMIN' : 'ADMIN',
    activo: b?.activo !== false,
    mustChangePassword: b?.debeCambiarPassword === true,
    ultimoAcceso: b?.ultimoAcceso ? new Date(b.ultimoAcceso).toISOString() : null,
    updatedAt: b?.updatedAt ? new Date(b.updatedAt).toISOString() : new Date().toISOString(),
  };
}

export async function apiGetAdminMe(): Promise<AdminUser> {
  const res = await apiRequest('/api/admin/me');
  if (res.ok && res.data?.admin) return mapAdminProfile(res.data.admin);
  throw new ApiError(res.error || 'No se pudo validar la sesión.', res.status);
}

/** Administradores registrados (solo SUPERADMIN). */
export async function apiListAdmins(): Promise<AdminUser[]> {
  const res = await apiRequest('/api/admin/usuarios');
  if (res.ok && Array.isArray(res.data)) return res.data.map(mapAdminProfile);
  throw new ApiError(res.error || 'No se pudo listar a los administradores.', res.status);
}

/** Asigna o corrige el correo corporativo (@carga-aerea.com) de un administrador (solo SUPERADMIN). */
export async function apiUpdateAdminEmail(adminId: string, email: string): Promise<AdminUser> {
  const res = await apiRequest(`/api/admin/usuarios/${encodeURIComponent(adminId)}/email`, {
    method: 'PATCH',
    body: JSON.stringify({ email }),
  });
  if (res.ok && res.data) return mapAdminProfile(res.data);
  throw new ApiError(res.error || 'No se pudo actualizar el correo.', res.status);
}

/** Genera una contraseña temporal para otro administrador (solo SUPERADMIN). Se muestra una sola vez. */
export async function apiResetAdminPassword(
  adminId: string,
): Promise<{ username: string; passwordTemporal: string; mensaje: string }> {
  const res = await apiRequest(
    `/api/admin/usuarios/${encodeURIComponent(adminId)}/restablecer-password`,
    { method: 'POST' },
  );
  if (!res.ok || typeof res.data?.passwordTemporal !== 'string') {
    throw new ApiError(res.error || 'No se pudo restablecer la contraseña.', res.status);
  }
  return {
    username: String(res.data.username ?? ''),
    passwordTemporal: res.data.passwordTemporal,
    mensaje: String(res.data.mensaje ?? ''),
  };
}

export async function apiUpdateAdminPassword(currentPassword: string, newPassword: string) {
  return apiRequest('/api/admin/password', {
    method: 'PUT',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function apiRegisterAdmin(data: {
  usuario: string;
  password: string;
  authorizationCode: string;
  email?: string;
}) {
  return apiRequest('/api/admin/registro', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// ============================================================
// EMPLEADOS
// ============================================================

export async function apiGetEmployees(params?: { q?: string }): Promise<Employee[]> {
  const query = params?.q ? `?q=${encodeURIComponent(params.q)}` : '';
  const res = await apiRequest(`/api/empleados${query}`);
  if (res.ok && Array.isArray(res.data)) return res.data.map(mapBackendEmployee);
  // Un 401/500 no es "no hay empleados": se propaga para no mostrar datos falsos.
  throw new ApiError(res.error || 'No se pudo consultar el directorio de empleados.', res.status);
}

export async function apiGetEmployeeByNumber(numero: string): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`);
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  if (res.status === 404) return null;
  throw new ApiError(res.error || 'No se pudo consultar el empleado', res.status);
}

export async function apiCreateEmployee(employee: {
  numeroEmpleado: string;
  nombreCompleto: string;
  sedeId?: string | null;
  areaId?: string | null;
  turnoId?: string | null;
  estado?: 'ACTIVO' | 'INACTIVO';
  motivoBaja?: string;
}): Promise<Employee | null> {
  const res = await apiRequest('/api/empleados', {
    method: 'POST',
    body: JSON.stringify(employee),
  });
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  throw new ApiError(res.error || 'Error al crear empleado', res.status);
}

// ============================================================
// BIOMETRÍA (siempre vía Express; el navegador no habla con FastAPI)
// ============================================================

/** Foto adjunta desde el Admin → JPEG ≤ 2 MB → POST /api/biometria/empleados/:numero/fotos. */
export async function apiRegistrarFotoBiometrica(
  numeroEmpleado: string,
  photo: string | Blob,
): Promise<void> {
  const fotoBase64 = await prepareJpegPhoto(photo);
  const res = await apiRequest(`/api/biometria/empleados/${encodeURIComponent(numeroEmpleado)}/fotos`, {
    method: 'POST',
    body: JSON.stringify({ fotoBase64 }),
    timeoutMs: 90_000,
  });
  if (!res.ok) throw new ApiError(res.error || 'No se pudo registrar la fotografía facial.', res.status);
}

/** Autorización temporal (token) para capturar el rostro del empleado en el Kiosco. */
export async function apiCreateEnrollmentAuthorization(
  numeroEmpleado: string,
): Promise<{ token: string; expiraEn: number }> {
  const res = await apiRequest('/api/biometria/enrolamientos', {
    method: 'POST',
    body: JSON.stringify({ numeroEmpleado }),
  });
  if (!res.ok || typeof res.data?.token !== 'string') {
    throw new ApiError(res.error || 'No se pudo autorizar el registro facial.', res.status);
  }
  return { token: res.data.token, expiraEn: Number(res.data.expiraEn) || 0 };
}

export interface EnrollmentSession {
  employee: Employee;
  expiraEn: number;
  capturasDisponibles: number;
}

/** Kiosco: valida el token de enrolamiento y devuelve el empleado autorizado. */
export async function apiGetEnrollmentSession(token: string): Promise<EnrollmentSession> {
  const res = await apiRequest('/api/biometria/enrolamiento', { authToken: token });
  if (!res.ok || !res.data?.empleado) {
    throw new ApiError(res.error || 'La autorización de registro facial no es válida.', res.status);
  }
  return {
    employee: mapBackendEmployee(res.data.empleado),
    expiraEn: Number(res.data.expiraEn) || 0,
    capturasDisponibles: Number(res.data.capturasDisponibles) || 0,
  };
}

/** Kiosco: envía una captura del enrolamiento (JPEG ≤ 2 MB). */
export async function apiUploadEnrollmentCapture(
  token: string,
  photo: string,
): Promise<{ capturasRestantes: number }> {
  const fotoBase64 = await prepareJpegPhoto(photo);
  const res = await apiRequest('/api/biometria/enrolamiento/fotos', {
    method: 'POST',
    body: JSON.stringify({ fotoBase64 }),
    authToken: token,
    timeoutMs: 90_000,
  });
  if (!res.ok) throw new ApiError(res.error || 'No se pudo registrar la captura.', res.status);
  return { capturasRestantes: Number(res.data?.capturasRestantes) || 0 };
}

export async function apiUpdateEmployee(
  numero: string,
  employee: {
    nombreCompleto?: string;
    sedeId?: string | null;
    areaId?: string | null;
    turnoId?: string | null;
    estado?: 'ACTIVO' | 'INACTIVO';
    motivoBaja?: string;
  },
): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`, {
    method: 'PUT',
    body: JSON.stringify(employee),
  });
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  throw new ApiError(res.error || 'Error al actualizar empleado', res.status);
}

/** Cambia el estado. Desactivar exige `motivo` (5–255); queda como motivo de baja. */
export async function apiToggleEmployeeStatus(
  numero: string,
  estado: 'ACTIVO' | 'INACTIVO',
  motivo?: string,
): Promise<Employee> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}/estado`, {
    method: 'PATCH',
    body: JSON.stringify(motivo === undefined ? { estado } : { estado, motivo }),
  });
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  throw new ApiError(res.error || 'Error al cambiar estado del empleado', res.status);
}

export interface EmployeeDeletionResult {
  /** BAJA_LOGICA: tenía historial y quedó INACTIVO; ELIMINADO: se borró del padrón. */
  tipo: 'BAJA_LOGICA' | 'ELIMINADO';
  mensaje: string;
  empleado: Employee | null;
}

export async function apiDeleteEmployee(
  numero: string,
  motivo: string,
): Promise<EmployeeDeletionResult> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`, {
    method: 'DELETE',
    body: JSON.stringify({ motivo }),
  });
  if (!res.ok) throw new ApiError(res.error || 'No se pudo eliminar al empleado.', res.status);
  const empleado = res.data?.empleado ? mapBackendEmployee(res.data.empleado) : null;
  return {
    tipo: res.data?.tipo === 'BAJA_LOGICA' || empleado ? 'BAJA_LOGICA' : 'ELIMINADO',
    mensaje: String(res.data?.mensaje || ''),
    empleado,
  };
}

// ============================================================
// ASISTENCIAS — KIOSCO (marcaje amarrado al reconocimiento facial)
// ============================================================

export type KioskMarkResult =
  | {
      status: 'REGISTRADO';
      employee: Employee;
      record: AttendanceRecord;
      dailyLogs: AttendanceRecord[];
      nextEvent: EventType | null;
    }
  | { status: 'JORNADA_COMPLETADA'; employee: Employee; dailyLogs: AttendanceRecord[] }
  | { status: 'INACTIVO'; employee: Employee; message: string }
  | {
      status: 'NO_RECONOCIDO' | 'ESPERA' | 'FOTO_INVALIDA' | 'SERVICIO_NO_DISPONIBLE' | 'ERROR';
      message: string;
      employee: Employee | null;
    };

function mapDailyLogs(raw: unknown, employee: Employee): AttendanceRecord[] {
  return (Array.isArray(raw) ? raw : []).map((record: any) =>
    mapBackendAttendanceRecord({
      ...record,
      numeroEmpleado: employee.employeeNumber,
      nombre: employee.fullName,
      sede: employee.sede || null,
      area: employee.area || null,
    }),
  );
}

/**
 * Envía SOLO la fotografía a POST /api/asistencias. Express la valida, la
 * reconoce en el servicio facial y registra el siguiente evento del empleado
 * reconocido (el navegador nunca indica a quién marcar).
 */
export async function apiMarkAttendanceByFace(photo: string): Promise<KioskMarkResult> {
  const fotoBase64 = await prepareJpegPhoto(photo);
  const res = await apiRequest('/api/asistencias', {
    method: 'POST',
    body: JSON.stringify({ fotoBase64 }),
    authToken: null,
    timeoutMs: 90_000,
  });
  const data = (res.data && typeof res.data === 'object' ? res.data : {}) as Record<string, any>;
  const employee = data.empleado ? mapBackendEmployee(data.empleado) : null;
  const message = String(data.mensaje || res.error || 'No se pudo registrar la asistencia.');

  if (res.ok && data.resultado === 'REGISTRADO' && employee && data.asistencia?.id) {
    const record = mapBackendAttendanceRecord({
      id: data.asistencia.id,
      tipo: data.tipo ?? data.asistencia.tipoAsistencia,
      estatusPuntualidad: data.estatusPuntualidad,
      minutosRetardo: data.minutosRetardo,
      minutosSalidaAnticipada: data.minutosSalidaAnticipada,
      fecha: data.fecha,
      hora: data.hora,
      timestamp: data.timestamp,
      fotografiaId: data.fotografiaId ?? null,
      numeroEmpleado: employee.employeeNumber,
      nombre: employee.fullName,
      sede: employee.sede || null,
      area: employee.area || null,
    });
    const siguiente = data.siguiente;
    return {
      status: 'REGISTRADO',
      employee,
      record,
      dailyLogs: mapDailyLogs(data.asistenciasHoy, employee),
      nextEvent: !siguiente || siguiente === 'JORNADA_COMPLETADA' ? null : toFrontendEventType(String(siguiente)),
    };
  }
  if (data.resultado === 'JORNADA_COMPLETADA' && employee) {
    return { status: 'JORNADA_COMPLETADA', employee, dailyLogs: mapDailyLogs(data.asistenciasHoy, employee) };
  }
  if (data.resultado === 'INACTIVO' && employee) return { status: 'INACTIVO', employee, message };
  const known = ['NO_RECONOCIDO', 'ESPERA', 'FOTO_INVALIDA', 'SERVICIO_NO_DISPONIBLE'] as const;
  const status = (known as readonly string[]).includes(data.resultado) ? data.resultado : 'ERROR';
  return { status, message, employee };
}

// ============================================================
// ASISTENCIAS — REPORTES ADMIN
// ============================================================

/** Traduce los filtros de la UI a los parámetros de query de Express. */
export function buildAttendanceParams(filters?: AttendanceFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filters?.dateExact) params.append('fecha', filters.dateExact);
  if (filters?.dateFrom) params.append('desde', filters.dateFrom);
  if (filters?.dateTo) params.append('hasta', filters.dateTo);
  if (filters?.month) params.append('mes', filters.month);
  const q = filters?.searchQuery?.trim();
  if (q) params.append('q', q);
  if (filters?.sede && filters.sede !== 'TODAS') params.append('sede', filters.sede);
  if (filters?.area && filters.area !== 'TODAS') params.append('area', filters.area);
  if (filters?.eventType && filters.eventType !== 'TODOS') {
    params.append('tipo', toBackendEventType(filters.eventType));
  }
  return params;
}

export interface AttendancePage {
  data: AttendanceRecord[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Máximo que acepta GET /api/asistencias por página. */
export const ATTENDANCE_PAGE_LIMIT = 50;

/** Una página del reportador de Express. Lanza error si el servidor falla (no devuelve [] silencioso). */
export async function apiGetAttendancePage(
  filters: AttendanceFilter | undefined,
  page = 1,
  limit = ATTENDANCE_PAGE_LIMIT,
): Promise<AttendancePage> {
  const params = buildAttendanceParams(filters);
  params.append('page', String(Math.max(1, Math.floor(page))));
  params.append('limit', String(Math.min(ATTENDANCE_PAGE_LIMIT, Math.max(1, Math.floor(limit)))));

  const res = await apiRequest(`/api/asistencias?${params.toString()}`);
  if (!res.ok || !res.data || !Array.isArray(res.data.data)) {
    throw new ApiError(res.error || 'No se pudieron consultar las asistencias.', res.status);
  }
  const total = Number(res.data.total) || 0;
  const pageLimit = Number(res.data.limit) || limit;
  return {
    data: res.data.data.map(mapBackendAttendanceRecord),
    total,
    page: Number(res.data.page) || page,
    limit: pageLimit,
    totalPages: Math.max(1, Number(res.data.totalPages) || Math.ceil(total / pageLimit)),
  };
}

// ============================================================
// DASHBOARD
// ============================================================

export interface DashboardSummary {
  fecha: string;
  empleados: { total: number; activos: number; inactivos: number };
  marcajes: {
    total: number;
    empleadosConMarcaje: number;
    porTipo: Record<EventType, number>;
    porPuntualidad: Record<'A_TIEMPO' | 'RETARDO' | 'SALIDA_ANTICIPADA' | 'NO_APLICA', number>;
    /** Hora local de México (0–23) → número de marcajes. */
    porHora: Map<number, number>;
    minutosRetardoTotal: number;
    minutosSalidaAnticipadaTotal: number;
  };
  ultimos: AttendanceRecord[];
}

const toCount = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export async function apiGetDashboardSummary(fecha?: string): Promise<DashboardSummary> {
  const query = fecha ? `?fecha=${encodeURIComponent(fecha)}` : '';
  const res = await apiRequest(`/api/dashboard/resumen${query}`);
  const d = res.data;
  if (!res.ok || !d || typeof d !== 'object' || !d.marcajes || !d.empleados) {
    throw new ApiError(res.error || 'No se pudo obtener el resumen del panel.', res.status);
  }
  const porTipo = d.marcajes.porTipo ?? {};
  const porPuntualidad = d.marcajes.porPuntualidad ?? {};
  const porHora = new Map<number, number>();
  for (const fila of Array.isArray(d.marcajes.porHora) ? d.marcajes.porHora : []) {
    porHora.set(Number(fila.hora), toCount(fila.total));
  }
  return {
    fecha: String(d.fecha ?? ''),
    empleados: {
      total: toCount(d.empleados.total),
      activos: toCount(d.empleados.activos),
      inactivos: toCount(d.empleados.inactivos),
    },
    marcajes: {
      total: toCount(d.marcajes.total),
      empleadosConMarcaje: toCount(d.marcajes.empleadosConMarcaje),
      porTipo: {
        ENTRADA: toCount(porTipo.ENTRADA),
        SALIDA_A_COMER: toCount(porTipo.SALIDA_A_COMER),
        REGRESO_DE_COMIDA: toCount(porTipo.REGRESO_DE_COMIDA),
        SALIDA: toCount(porTipo.SALIDA),
      },
      porPuntualidad: {
        A_TIEMPO: toCount(porPuntualidad.A_TIEMPO),
        RETARDO: toCount(porPuntualidad.RETARDO),
        SALIDA_ANTICIPADA: toCount(porPuntualidad.SALIDA_ANTICIPADA),
        NO_APLICA: toCount(porPuntualidad.NO_APLICA),
      },
      porHora,
      minutosRetardoTotal: toCount(d.marcajes.minutosRetardoTotal),
      minutosSalidaAnticipadaTotal: toCount(d.marcajes.minutosSalidaAnticipadaTotal),
    },
    ultimos: Array.isArray(d.ultimos) ? d.ultimos.map(mapBackendAttendanceRecord) : [],
  };
}

// ============================================================
// EXPORTACIÓN .XLSX (generada por Express)
// ============================================================

function filenameFromDisposition(header: string | null, fallback: string): string {
  const match = header ? /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header) : null;
  return match ? decodeURIComponent(match[1]) : fallback;
}

/** Descarga el Excel nativo de GET /api/asistencias/exportar con los mismos filtros del reporte. */
export async function apiDownloadAttendanceExport(
  filters?: AttendanceFilter,
): Promise<{ blob: Blob; filename: string }> {
  const headers = new Headers();
  const token = getStoredToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  let response: Response;
  try {
    response = await fetch(
      apiUrl(`/api/asistencias/exportar?${buildAttendanceParams(filters).toString()}`),
      { headers, signal: controller.signal },
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('La generación del Excel tardó demasiado.');
    }
    throw new Error('No se pudo conectar con el servidor para exportar.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    notifyAuthFailure('/api/asistencias/exportar', response.status, body, !!token);
    const message =
      body && typeof body === 'object' && (body.mensaje || body.error)
        ? body.mensaje || body.error
        : `Error HTTP ${response.status} al exportar.`;
    throw new ApiError(message, response.status);
  }

  return {
    blob: await response.blob(),
    filename: filenameFromDisposition(
      response.headers.get('content-disposition'),
      'Asistencias.xlsx',
    ),
  };
}

// ============================================================
// ASISTENCIAS — CORRECCIÓN / ELIMINACIÓN (auditadas con motivo)
// ============================================================

export async function apiCorrectAttendance(
  attendanceId: string,
  tipo: EventType,
  motivo: string,
): Promise<string> {
  const res = await apiRequest(`/api/asistencias/${encodeURIComponent(attendanceId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ tipo: toBackendEventType(tipo), motivo }),
  });
  if (!res.ok) throw new ApiError(res.error || 'No se pudo corregir la asistencia.', res.status);
  return String(res.data?.mensaje || 'Asistencia corregida.');
}

export async function apiDeleteAttendance(attendanceId: string, motivo: string): Promise<string> {
  const res = await apiRequest(`/api/asistencias/${encodeURIComponent(attendanceId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ motivo }),
  });
  if (!res.ok) throw new ApiError(res.error || 'No se pudo eliminar la asistencia.', res.status);
  return String(res.data?.mensaje || 'Asistencia eliminada.');
}

export async function apiGetAttendancePhoto(attendanceId: string): Promise<Blob> {
  const headers = new Headers({ Accept: 'image/*' });
  const token = getStoredToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let response: Response;
  try {
    response = await fetch(
      apiUrl(`/api/asistencias/${encodeURIComponent(attendanceId)}/fotografia`),
      { headers, signal: controller.signal },
    );
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('La descarga de la fotografía tardó demasiado.');
    }
    throw new Error('No se pudo conectar para descargar la fotografía.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    notifyAuthFailure('/api/asistencias/fotografia', response.status, body, !!token);
    const message =
      body && typeof body === 'object' && (body.mensaje || body.error)
        ? body.mensaje || body.error
        : `Error HTTP ${response.status} al descargar la fotografía.`;
    throw new ApiError(message, response.status);
  }

  const photo = await response.blob();
  if (!photo.type.startsWith('image/')) {
    throw new Error('El servidor no devolvió un archivo de imagen válido.');
  }
  return photo;
}
