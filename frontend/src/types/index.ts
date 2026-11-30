export type EmployeeStatus = 'ACTIVO' | 'INACTIVO';

export type EventType =
  | 'ENTRADA'
  | 'SALIDA_A_COMER'
  | 'REGRESO_DE_COMIDA'
  | 'SALIDA';

// Labels para mostrar en UI
export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  ENTRADA: 'Entrada',
  SALIDA_A_COMER: 'Salida a comer',
  REGRESO_DE_COMIDA: 'Regreso de comida',
  SALIDA: 'Salida',
};

export type PunctualityStatus =
  | 'A_TIEMPO'
  | 'A TIEMPO'
  | 'RETARDO'
  | 'SALIDA_ANTICIPADA'
  | 'NO_APLICA'
  | 'EN HORARIO';

export const PUNCTUALITY_LABELS: Record<PunctualityStatus, string> = {
  A_TIEMPO: 'A tiempo',
  'A TIEMPO': 'A tiempo',
  RETARDO: 'Retardo',
  SALIDA_ANTICIPADA: 'Salida anticipada',
  NO_APLICA: 'No aplica',
  'EN HORARIO': 'En horario',
};

/**
 * Texto único para estatus de puntualidad en reportes, dashboard y kiosco.
 * Los minutos los calcula Express contra el turno; si un registro histórico no
 * los tiene, se indica en lugar de inventar un 0.
 */
export function punctualityLabel(
  status: string | null | undefined,
  lateMinutes?: number | null,
  earlyLeaveMinutes?: number | null,
): string {
  const parsed = parsePunctualityStatus(status);
  if (!parsed) return PUNCTUALITY_LABELS.NO_APLICA;

  if (parsed === 'RETARDO') {
    const minutes = lateMinutesOrNull(lateMinutes);
    return minutes === null
      ? `${PUNCTUALITY_LABELS.RETARDO} (minutos no disponibles)`
      : `${PUNCTUALITY_LABELS.RETARDO} (+${minutes} min)`;
  }
  if (parsed === 'SALIDA_ANTICIPADA') {
    const minutes = lateMinutesOrNull(earlyLeaveMinutes);
    return minutes === null
      ? PUNCTUALITY_LABELS.SALIDA_ANTICIPADA
      : `${PUNCTUALITY_LABELS.SALIDA_ANTICIPADA} (−${minutes} min)`;
  }
  return PUNCTUALITY_LABELS[parsed];
}

/**
 * Minutos de retardo informados por el frontend, o null cuando no hay dato real.
 * Nunca devuelve 0 como sustituto de un valor ausente.
 */
export function lateMinutesOrNull(
  lateMinutes: number | null | undefined,
): number | null {
  return typeof lateMinutes === 'number' && Number.isFinite(lateMinutes)
    ? lateMinutes
    : null;
}

/** Etiqueta para totales/celdas de minutos cuando el dato no está disponible. */
export const LATE_MINUTES_UNAVAILABLE = 'No disponible';

const PUNCTUALITY_STATUS_ALIASES: Record<string, PunctualityStatus> = {
  A_TIEMPO: 'A_TIEMPO',
  RETARDO: 'RETARDO',
  SALIDA_ANTICIPADA: 'SALIDA_ANTICIPADA',
  NO_APLICA: 'NO_APLICA',
  // Valor histórico local de la UI para eventos sin tolerancia.
  EN_HORARIO: 'NO_APLICA',
};

function punctualityStatusKey(status: string): string {
  return status.trim().toUpperCase().replace(/[\s_-]+/g, '_');
}

export function parsePunctualityStatus(status: unknown): PunctualityStatus | null {
  if (typeof status !== 'string' || !status.trim()) return null;
  return PUNCTUALITY_STATUS_ALIASES[punctualityStatusKey(status)] ?? null;
}

export function normalizePunctualityStatus(
  status: string | null | undefined,
): PunctualityStatus {
  return parsePunctualityStatus(status) ?? 'NO_APLICA';
}

export function hasRecognizedPunctualityStatus(status: unknown): boolean {
  return parsePunctualityStatus(status) !== null;
}

export interface Catalogo {
  id: string;
  nombre: string;
  descripcion?: string | null;
}

export interface TurnoCatalogo extends Catalogo {
  /** "HH:MM" en hora local de México. */
  horaEntrada: string | null;
  horaSalida: string | null;
  toleranciaMinutos: number | null;
}

export interface Employee {
  // Campos canónicos del backend; pueden derivarse de los aliases de UI.
  numeroEmpleado?: string;
  nombreCompleto?: string;
  sedeId?: string | null;
  areaId?: string | null;
  turnoId?: string | null;
  // El backend expone sede/area como cadenas; Catalogo se usa solo en catálogos.
  sede: string;
  area: string;
  turno?: string | null;
  estado?: EmployeeStatus;
  fechaRegistro?: string;
  // Campos de compatibilidad UI (derivados)
  employeeNumber: string;   // = numeroEmpleado
  fullName: string;         // = nombreCompleto
  status: EmployeeStatus;   // = estado
  id?: string;
  registeredAt?: string;    // = fechaRegistro
  referencePhotoUrl?: string;
  /** Baja lógica (solo INACTIVO): instante ISO y motivo registrados por Express. */
  fechaBaja?: string | null;
  motivoBaja?: string | null;
}

export interface AttendanceRecord {
  id: string;
  employeeNumber: string;
  employeeName: string;
  eventType: EventType;
  punctualityStatus: PunctualityStatus;
  /** Valor crudo del backend cuando no se reconoció; se recalcula localmente. */
  punctualityStatusRaw?: string | null;
  /** Minutos de retardo calculados por Express (solo RETARDO). */
  lateMinutes?: number;
  /** Minutos de salida anticipada calculados por Express (solo SALIDA_ANTICIPADA). */
  earlyLeaveMinutes?: number;
  date: string;
  time: string;
  timestamp: number;
  sede: string | null;
  area: string | null;
  fotografiaId: string | null;
  photoUrl: string;
}

export interface AttendanceFilter {
  dateExact?: string;
  dateFrom?: string;
  dateTo?: string;
  month?: string;
  sede?: string;
  area?: string;
  eventType?: EventType | 'TODOS';
  searchQuery?: string;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  passwordHash?: string;
  mustChangePassword: boolean;
  updatedAt: string;
  rol?: 'SUPERADMIN' | 'ADMIN';
  nombre?: string;
  activo?: boolean;
  /** Acceso anterior registrado en PostgreSQL (ISO) o null si es el primero. */
  ultimoAcceso?: string | null;
}

export type AdminTab = 'dashboard' | 'employees' | 'reports' | 'settings';
export type AppView = 'kiosk' | 'admin' | 'login';
