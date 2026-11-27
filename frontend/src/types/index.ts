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
  NO_APLICA: 'N/A',
  'EN HORARIO': 'En horario',
};

export interface Catalogo {
  id: string;
  nombre: string;
  descripcion?: string | null;
}

export interface Employee {
  id: string;
  employeeNumber: string;
  fullName: string;
  sede: string;
  area: string;
  status: EmployeeStatus;
  registeredAt: string;
  referencePhotoUrl?: string;
  numeroEmpleado?: string;
  nombreCompleto?: string;
  sedeId?: string | null;
  areaId?: string | null;
  turnoId?: string | null;
  turno?: Catalogo | null;
  estado?: EmployeeStatus;
  fechaRegistro?: string;
}

export interface AttendanceRecord {
  id: string;
  employeeNumber: string;
  employeeName: string;
  eventType: EventType;
  punctualityStatus: PunctualityStatus;
  date: string;
  time: string;
  timestamp: number;
  sede: string | null;
  area: string | null;
  fotografiaId: string | null;
  photoUrl: string;
  lateMinutes: number;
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
  passwordHash: string;
  mustChangePassword: boolean;
  updatedAt: string;
  rol?: 'SUPERADMIN' | 'ADMIN';
  nombre?: string;
  activo?: boolean;
}

export type AdminTab = 'dashboard' | 'employees' | 'reports' | 'settings';
export type AppView = 'kiosk' | 'admin' | 'login';
