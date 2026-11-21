import type {
  AttendanceFilter,
  AttendanceRecord,
  Catalogo,
  Employee,
  EventType,
  PunctualityStatus,
} from '../types';

const API_BASE = '/api';
const TOKEN_KEY = 'cargo_jwt_token';

// ============================================================
// CONVERSIÓN DE EVENTOS
// ============================================================

export function toFrontendEventType(tipo: string): EventType {
  // Backend v1.0 usa SALIDA_A_COMER
  switch (tipo) {
    case 'SALIDA_A_COMER':
    case 'SALIDA A COMER':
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
  try {
    if (remember) localStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.setItem(TOKEN_KEY, token);
  } catch { /* ignorar */ }
}

export function removeStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  } catch { /* ignorar */ }
}

// ============================================================
// CLIENTE HTTP BASE
// ============================================================

interface RequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestOptions = {},
): Promise<{ ok: boolean; status: number; data?: T; error?: string }> {
  const { timeoutMs = 8000, headers = {}, ...rest } = options;
  const token = getStoredToken();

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
    const url = path.startsWith('/') ? path : `${API_BASE}/${path}`;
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

export function mapBackendEmployee(b: any): Employee {
  return {
    numeroEmpleado: String(b.numeroEmpleado || '').trim(),
    nombreCompleto: String(b.nombreCompleto || '').trim(),
    sedeId: b.sedeId ?? null,
    areaId: b.areaId ?? null,
    turnoId: b.turnoId ?? null,
    sede: b.sede ?? null,
    area: b.area ?? null,
    turno: b.turno ?? null,
    estado: (b.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
    fechaRegistro: b.fechaRegistro ? new Date(b.fechaRegistro).toISOString() : new Date().toISOString(),
    // Aliases de compatibilidad UI
    employeeNumber: String(b.numeroEmpleado || '').trim(),
    fullName: String(b.nombreCompleto || '').trim(),
    status: (b.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
  };
}

export function mapBackendAttendanceRecord(b: any): AttendanceRecord {
  const eventType = toFrontendEventType(b.tipo || b.tipoAsistencia || '');
  return {
    id: String(b.id || ''),
    employeeNumber: String(b.numeroEmpleado || (b.empleado?.numeroEmpleado ?? '')),
    employeeName: String(b.nombre || (b.empleado?.nombreCompleto ?? '')),
    eventType,
    punctualityStatus: (b.estatusPuntualidad || 'NO_APLICA') as PunctualityStatus,
    date: String(b.fecha || ''),
    time: String(b.hora || '').slice(0, 8),
    timestamp: b.timestamp ? new Date(b.timestamp).getTime() : Date.now(),
    sede: b.sede ?? null,
    area: b.area ?? null,
    fotografiaId: b.fotografiaId ?? null,
    photoUrl: b.fotografiaId ? `/api/asistencias/${b.id}/fotografia` : '',
  };
}

// ============================================================
// CATÁLOGOS
// ============================================================

export async function apiGetSedes(): Promise<Catalogo[]> {
  const res = await apiRequest('/api/catalogos/sedes');
  return res.ok && Array.isArray(res.data) ? res.data : [];
}

export async function apiGetAreas(): Promise<Catalogo[]> {
  const res = await apiRequest('/api/catalogos/areas');
  return res.ok && Array.isArray(res.data) ? res.data : [];
}

export async function apiGetTurnos(): Promise<Catalogo[]> {
  const res = await apiRequest('/api/catalogos/turnos');
  return res.ok && Array.isArray(res.data) ? res.data : [];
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

export async function apiGetAdminMe() {
  return apiRequest('/api/admin/me');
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
  return [];
}

export async function apiGetActiveEmployees(): Promise<Employee[]> {
  const res = await apiRequest('/api/empleados-activos');
  if (res.ok && Array.isArray(res.data)) return res.data.map(mapBackendEmployee);
  return [];
}

export async function apiGetEmployeeByNumber(numero: string): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`);
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  return null;
}

export async function apiCreateEmployee(employee: {
  numeroEmpleado: string;
  nombreCompleto: string;
  sedeId?: string | null;
  areaId?: string | null;
  turnoId?: string | null;
  estado?: 'ACTIVO' | 'INACTIVO';
}): Promise<Employee | null> {
  const res = await apiRequest('/api/empleados', {
    method: 'POST',
    body: JSON.stringify(employee),
  });
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  throw new Error(res.error || 'Error al crear empleado');
}

export async function apiUpdateEmployee(
  numero: string,
  employee: {
    nombreCompleto?: string;
    sedeId?: string | null;
    areaId?: string | null;
    turnoId?: string | null;
    estado?: 'ACTIVO' | 'INACTIVO';
  },
): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`, {
    method: 'PUT',
    body: JSON.stringify(employee),
  });
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  throw new Error(res.error || 'Error al actualizar empleado');
}

export async function apiToggleEmployeeStatus(
  numero: string,
  estado: 'ACTIVO' | 'INACTIVO',
): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}/estado`, {
    method: 'PATCH',
    body: JSON.stringify({ estado }),
  });
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  throw new Error(res.error || 'Error al cambiar estado del empleado');
}

export async function apiDeleteEmployee(numero: string): Promise<{ ok: boolean; mensaje: string }> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`, { method: 'DELETE' });
  return { ok: res.ok, mensaje: res.data?.mensaje || res.error || '' };
}

// ============================================================
// ASISTENCIAS — KIOSCO
// ============================================================

export async function apiGetDailyLogs(numero: string): Promise<{
  eventos: EventType[];
  siguiente: EventType | null;
  asistencias: AttendanceRecord[];
}> {
  const res = await apiRequest(`/api/asistencias/hoy/${encodeURIComponent(numero)}`);
  if (res.ok && res.data) {
    const rawEventos = Array.isArray(res.data.eventos) ? res.data.eventos : [];
    const eventos = rawEventos.map(toFrontendEventType);
    const siguiente =
      res.data.siguiente === 'JORNADA_COMPLETADA' || !res.data.siguiente
        ? null
        : toFrontendEventType(res.data.siguiente);
    const rawAsistencias = Array.isArray(res.data.asistencias) ? res.data.asistencias : [];
    const asistencias = rawAsistencias.map(mapBackendAttendanceRecord);
    return { eventos, siguiente, asistencias };
  }
  return { eventos: [], siguiente: 'ENTRADA', asistencias: [] };
}

export async function apiAddAttendanceRecord(record: {
  numeroEmpleado: string;
  tipo: EventType;
  fotoBase64: string;
}) {
  const res = await apiRequest('/api/asistencias', {
    method: 'POST',
    body: JSON.stringify({
      numeroEmpleado: record.numeroEmpleado,
      tipo: toBackendEventType(record.tipo),
      fotoBase64: record.fotoBase64,
    }),
  });
  if (!res.ok) throw new Error(res.error || 'Error al registrar asistencia');
  return res.data;
}

// ============================================================
// ASISTENCIAS — REPORTES ADMIN
// ============================================================

export async function apiGetAttendanceRecords(
  filters?: AttendanceFilter,
): Promise<AttendanceRecord[]> {
  const params = new URLSearchParams();
  if (filters?.dateExact) params.append('fecha', filters.dateExact);
  if (filters?.dateFrom) params.append('desde', filters.dateFrom);
  if (filters?.dateTo) params.append('hasta', filters.dateTo);
  if (filters?.month) params.append('mes', filters.month);
  if (filters?.searchQuery) params.append('q', filters.searchQuery);
  if (filters?.sede && filters.sede !== 'TODAS') params.append('sede', filters.sede);
  if (filters?.area && filters.area !== 'TODAS') params.append('area', filters.area);
  if (filters?.eventType && filters.eventType !== 'TODOS') {
    params.append('tipo', toBackendEventType(filters.eventType));
  }
  params.append('limit', '50');

  const res = await apiRequest(`/api/asistencias?${params.toString()}`);
  if (res.ok && res.data?.data && Array.isArray(res.data.data)) {
    return res.data.data.map(mapBackendAttendanceRecord);
  }
  return [];
}
