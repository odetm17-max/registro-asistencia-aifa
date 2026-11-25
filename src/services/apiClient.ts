import type {
  AttendanceFilter,
  AttendanceRecord,
  Employee,
  EventType,
} from '../types';

const API_BASE = '/api';
const TOKEN_KEY = 'cargo_jwt_token';

// ============================================================
// CONVERSIÓN DE EVENTOS (Frontend con espacios <-> Backend con guiones)
// ============================================================
export function toBackendEventType(tipo: EventType | string): string {
  switch (tipo) {
    case 'SALIDA A COMIDA':
    case 'SALIDA_A_COMIDA':
      return 'SALIDA_A_COMIDA';
    case 'REGRESO DE COMIDA':
    case 'REGRESO_DE_COMIDA':
      return 'REGRESO_DE_COMIDA';
    case 'ENTRADA':
      return 'ENTRADA';
    case 'SALIDA':
      return 'SALIDA';
    default:
      return tipo.replace(/\s+/g, '_');
  }
}

export function toFrontendEventType(tipo: string): EventType {
  switch (tipo) {
    case 'SALIDA_A_COMIDA':
    case 'SALIDA A COMIDA':
      return 'SALIDA A COMIDA';
    case 'REGRESO_DE_COMIDA':
    case 'REGRESO DE COMIDA':
      return 'REGRESO DE COMIDA';
    case 'ENTRADA':
      return 'ENTRADA';
    case 'SALIDA':
      return 'SALIDA';
    default:
      return (tipo.replace(/_/g, ' ') as EventType) || 'ENTRADA';
  }
}

// ============================================================
// GESTIÓN DE TOKENS JWT
// ============================================================
export function getStoredToken(): string | null {
  try {
    return (
      localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY)
    );
  } catch {
    return null;
  }
}

export function setStoredToken(token: string, remember = true): void {
  try {
    if (remember) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    // ignorar fallo de almacenamiento
  }
}

export function removeStoredToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignorar fallo
  }
}

// ============================================================
// CLIENTE HTTP CON FETCH Y AUTENTICACIÓN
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

  if (token) {
    reqHeaders['Authorization'] = `Bearer ${token}`;
  }

  if (
    rest.body &&
    typeof rest.body === 'string' &&
    !reqHeaders['Content-Type']
  ) {
    reqHeaders['Content-Type'] = 'application/json';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const url = path.startsWith('/') ? path : `${API_BASE}/${path}`;
    const response = await fetch(url, {
      ...rest,
      headers: reqHeaders,
      signal: controller.signal,
    });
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
      error: isAbort ? 'Tiempo de espera agotado con el servidor' : 'No se pudo conectar con el servidor backend',
    };
  }
}

// ============================================================
// VERIFICAR DISPONIBILIDAD DEL BACKEND
// ============================================================
export async function checkBackendHealth(): Promise<boolean> {
  const res = await apiRequest('/api/health', { timeoutMs: 2000 });
  return res.ok && res.data?.ok === true;
}

// ============================================================
// MAPEO DE DATOS BACKEND <-> FRONTEND
// ============================================================
export function mapBackendEmployee(b: any): Employee {
  return {
    id: b.id || `emp-${b.numeroEmpleado}`,
    employeeNumber: String(b.numeroEmpleado || '').trim(),
    fullName: String(b.nombre || '').trim(),
    sede: String(b.sede || 'Sede Central').trim(),
    area: String(b.area || 'General').trim(),
    status: (b.estado === 'INACTIVO' ? 'INACTIVO' : 'ACTIVO') as 'ACTIVO' | 'INACTIVO',
    registeredAt: b.fechaRegistro ? new Date(b.fechaRegistro).toISOString() : new Date().toISOString(),
    referencePhotoUrl: b.fotoReferenciaUrl || undefined,
  };
}

export function mapBackendAttendanceRecord(b: any): AttendanceRecord {
  const eventType = toFrontendEventType(b.tipo);
  return {
    id: String(b.id || `rec-${Date.now()}`),
    employeeNumber: String(b.numeroEmpleado || (b.empleado?.numeroEmpleado ?? '')),
    employeeName: String(b.nombre || (b.empleado?.nombre ?? '')),
    eventType,
    date: String(b.fecha || ''),
    time: String(b.hora || '').slice(0, 8),
    timestamp: b.timestamp ? new Date(b.timestamp).getTime() : Date.now(),
    photoUrl: b.fotografiaId
      ? `/api/asistencias/${b.id}/fotografia`
      : b.fotoUrl || '',
    punctualityStatus: b.estatusPuntualidad || 'A TIEMPO',
    lateMinutes: Number(b.minutosRetardo || 0),
  };
}

// ============================================================
// MÉTODOS DE LA API REST
// ============================================================

// Autenticación Administrador
export async function apiLogin(usuario: string, password: string, remember = true) {
  const res = await apiRequest('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ usuario, password }),
  });
  if (res.ok && res.data?.token) {
    setStoredToken(res.data.token, remember);
  }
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
  email: string;
  password: string;
  authorizationCode: string;
}) {
  return apiRequest('/api/admin/registro', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

// Empleados
export async function apiGetEmployees(params?: { q?: string }): Promise<Employee[]> {
  const query = params?.q ? `?q=${encodeURIComponent(params.q)}` : '';
  const res = await apiRequest(`/api/empleados${query}`);
  if (res.ok && Array.isArray(res.data)) {
    return res.data.map(mapBackendEmployee);
  }
  return [];
}

export async function apiGetActiveEmployees(): Promise<Employee[]> {
  const res = await apiRequest('/api/empleados-activos');
  if (res.ok && Array.isArray(res.data)) {
    return res.data.map(mapBackendEmployee);
  }
  return [];
}

export async function apiGetEmployeeByNumber(numero: string): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`);
  if (res.ok && res.data) {
    return mapBackendEmployee(res.data);
  }
  return null;
}

export async function apiCreateEmployee(employee: Partial<Employee>): Promise<Employee | null> {
  const res = await apiRequest('/api/empleados', {
    method: 'POST',
    body: JSON.stringify({
      numeroEmpleado: employee.employeeNumber,
      nombre: employee.fullName,
      sede: employee.sede,
      area: employee.area,
      estado: employee.status ?? 'ACTIVO',
    }),
  });
  if (res.ok && res.data) {
    return mapBackendEmployee(res.data);
  }
  throw new Error(res.error || 'Error al crear empleado en el backend');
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
  if (import.meta.env.DEV) return 'http://localhost:8000';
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

export async function apiUpdateEmployee(numero: string, employee: Partial<Employee>): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`, {
    method: 'PUT',
    body: JSON.stringify({
      nombre: employee.fullName,
      sede: employee.sede,
      area: employee.area,
      estado: employee.status,
    }),
  });
  if (res.ok && res.data) {
    return mapBackendEmployee(res.data);
  }
  throw new Error(res.error || 'Error al actualizar empleado en el backend');
}

export async function apiToggleEmployeeStatus(numero: string, estado: 'ACTIVO' | 'INACTIVO'): Promise<Employee | null> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}/estado`, {
    method: 'PATCH',
    body: JSON.stringify({ estado }),
  });
  if (res.ok && res.data) {
    return mapBackendEmployee(res.data);
  }
  throw new Error(res.error || 'Error al cambiar estado del empleado');
}

export async function apiDeleteEmployee(numero: string): Promise<{ ok: boolean; mensaje: string }> {
  const res = await apiRequest(`/api/empleados/${encodeURIComponent(numero)}`, {
    method: 'DELETE',
  });
  return { ok: res.ok, mensaje: res.data?.mensaje || res.error || '' };
}

// Asistencias Kiosco & Servidor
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
  if (!res.ok) {
    throw new Error(res.error || 'Error al registrar asistencia en el servidor');
  }
  return res.data;
}

// Reportes Administrativos de Asistencia
export async function apiGetAttendanceRecords(filters?: AttendanceFilter): Promise<AttendanceRecord[]> {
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
