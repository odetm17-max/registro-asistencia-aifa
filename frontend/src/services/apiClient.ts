import {
  parsePunctualityStatus,
  type AttendanceFilter,
  type AttendanceRecord,
  type Catalogo,
  type Employee,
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
    // Aliases de compatibilidad UI
    employeeNumber: String(b.numeroEmpleado || '').trim(),
    fullName: String(b.nombreCompleto || '').trim(),
    status: (b.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
  };
}

export function mapBackendAttendanceRecord(b: any): AttendanceRecord {
  const eventType = toFrontendEventType(b.tipo || b.tipoAsistencia || '');
  const punctuality = parsePunctualityStatus(b.estatusPuntualidad);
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
    lateMinutes: Number(b.lateMinutes ?? b.minutosRetardo ?? 0),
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
}): Promise<Employee | null> {
  const res = await apiRequest('/api/empleados', {
    method: 'POST',
    body: JSON.stringify(employee),
  });
  if (res.ok && res.data) return mapBackendEmployee(res.data);
  throw new ApiError(res.error || 'Error al crear empleado', res.status);
}

async function toBiometricPhotoFile(photo: string | File): Promise<File> {
  let source: Blob;
  if (typeof photo === 'string') {
    const dataUrl = photo.startsWith('data:')
      ? photo
      : `data:image/jpeg;base64,${photo}`;
    let response: Response;
    try {
      response = await fetch(dataUrl);
    } catch {
      throw new Error('No se pudo leer la fotografía seleccionada.');
    }
    if (!response.ok) {
      throw new Error('No se pudo leer la fotografía seleccionada.');
    }
    source = await response.blob();
  } else {
    source = photo;
  }

  const sourceType = source.type.toLowerCase();
  if (sourceType === 'image/jpeg' || sourceType === 'image/webp') {
    const extension = sourceType === 'image/webp' ? 'webp' : 'jpg';
    return new File([source], `fotografia.${extension}`, { type: sourceType });
  }

  if (sourceType && !sourceType.startsWith('image/')) {
    throw new Error('El archivo seleccionado no es una imagen.');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(source);
  } catch {
    throw new Error('No se pudo abrir la fotografía seleccionada.');
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('No se pudo preparar la fotografía para el registro facial.');
    }
    context.drawImage(bitmap, 0, 0);

    const jpeg = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('No se pudo convertir la fotografía a JPEG.'));
        },
        'image/jpeg',
        0.9,
      );
    });
    return new File([jpeg], 'fotografia.jpg', { type: 'image/jpeg' });
  } finally {
    bitmap.close();
  }
}

export interface FacialRecognitionResult {
  matched: boolean;
  numero_empleado: string | null;
  nombre: string | null;
  area: string | null;
  sede: string | null;
  estado: Employee['status'] | null;
  distancia: number | null;
  umbral: number | null;
}

function isFacialRecognitionResult(value: unknown): value is FacialRecognitionResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as Record<string, unknown>;
  return (
    typeof result.matched === 'boolean' &&
    (typeof result.numero_empleado === 'string' || result.numero_empleado === null) &&
    (typeof result.nombre === 'string' || result.nombre === null) &&
    (typeof result.area === 'string' || result.area === null) &&
    (typeof result.sede === 'string' || result.sede === null) &&
    (result.estado === 'ACTIVO' || result.estado === 'INACTIVO' || result.estado === null) &&
    (typeof result.distancia === 'number' || result.distancia === null) &&
    (typeof result.umbral === 'number' || result.umbral === null)
  );
}

function getFacialApiBaseUrl(): string {
  const configuredUrl = import.meta.env.VITE_FACE_API_URL?.trim();
  if (configuredUrl) return configuredUrl.replace(/\/+$/, '');
  // En desarrollo se usa el proxy de Vite (/face-api -> 127.0.0.1:8000):
  // funciona desde cualquier IP/dispositivo y evita bloqueos por CORS.
  if (import.meta.env.DEV) return '/face-api';
  throw new Error(
    'Falta configurar VITE_FACE_API_URL con la URL compartida del servicio facial.',
  );
}

export async function apiReconocerRostro(
  fotoBase64: string,
): Promise<FacialRecognitionResult> {
  const file = await toBiometricPhotoFile(fotoBase64);
  const formData = new FormData();
  formData.append('file', file);

  const baseUrl = getFacialApiBaseUrl();
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 60_000);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/reconocer-rostro`, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('El reconocimiento facial tardó demasiado. Intente capturar la foto nuevamente.');
    }
    throw new Error(
      'El servicio de reconocimiento facial no está disponible. Verifique que FastAPI esté iniciado e intente de nuevo.',
    );
  } finally {
    window.clearTimeout(timeout);
  }

  const contentType = response.headers.get('content-type') || '';
  const body: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : null;

  if (!response.ok) {
    const detail =
      body && typeof body === 'object' && 'detail' in body ? body.detail : null;
    const message = typeof detail === 'string'
      ? detail
      : Array.isArray(detail)
        ? detail.map((item) => (
          typeof item === 'object' && item && 'msg' in item ? item.msg : ''
        )).filter(Boolean).join(' ')
        : `Error HTTP ${response.status} durante el reconocimiento facial.`;
    throw new Error(message);
  }

  if (!isFacialRecognitionResult(body)) {
    throw new Error('El servicio facial devolvió una respuesta inválida.');
  }
  return body;
}

export async function apiRegistrarFotoBiometrica(data: {
  nombre: string;
  numeroEmpleado: string;
  area: string;
  sede: string;
  estado: Employee['status'];
  fotoBase64: string | File;
}): Promise<void> {
  const file = await toBiometricPhotoFile(data.fotoBase64);
  const formData = new FormData();
  formData.append('file', file);
  formData.append('nombre', data.nombre);
  formData.append('numero_empleado', data.numeroEmpleado);
  formData.append('area', data.area);
  formData.append('sede', data.sede);
  formData.append('estado', data.estado);

  const baseUrl = getFacialApiBaseUrl();
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/registros-fotograficos`, {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      'No se pudo conectar con el servicio facial. El empleado sí quedó guardado; verifica que FastAPI esté disponible.',
    );
  }

  const contentType = response.headers.get('content-type') || '';
  const responseBody: unknown = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    const detail =
      responseBody && typeof responseBody === 'object' && 'detail' in responseBody
        ? responseBody.detail
        : null;
    const message = typeof detail === 'string'
      ? detail
      : Array.isArray(detail)
        ? detail.map((item) => (typeof item === 'object' && item && 'msg' in item ? item.msg : '')).filter(Boolean).join(' ')
        : `Error HTTP ${response.status} al registrar la fotografía facial.`;
    throw new Error(message);
  }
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
  throw new ApiError(res.error || 'Error al actualizar empleado', res.status);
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
  if (!res.ok || !res.data) {
    throw new Error(res.error || 'No se pudieron consultar los eventos del día');
  }

  const rawEventos = Array.isArray(res.data.eventos) ? res.data.eventos : [];
  const eventos = rawEventos.map(toFrontendEventType);
  const siguiente =
    res.data.siguiente === 'JORNADA_COMPLETADA' || !res.data.siguiente
      ? null
      : toFrontendEventType(res.data.siguiente);
  const rawAsistencias = Array.isArray(res.data.asistencias) ? res.data.asistencias : [];
  const asistencias = rawAsistencias.map((record: any) => ({
    ...mapBackendAttendanceRecord(record),
    employeeNumber: numero,
  }));
  return { eventos, siguiente, asistencias };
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
