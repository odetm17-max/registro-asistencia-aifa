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
  | 'RETARDO'
  | 'SALIDA_ANTICIPADA'
  | 'NO_APLICA';

export const PUNCTUALITY_LABELS: Record<PunctualityStatus, string> = {
  A_TIEMPO: 'A tiempo',
  RETARDO: 'Retardo',
  SALIDA_ANTICIPADA: 'Salida anticipada',
  NO_APLICA: 'N/A',
};

export interface Catalogo {
  id: string;
  nombre: string;
  descripcion?: string | null;
}

export interface Employee {
  numeroEmpleado: string;
  nombreCompleto: string;
  sedeId: string | null;
  areaId: string | null;
  turnoId: string | null;
  sede: Catalogo | null;
  area: Catalogo | null;
  turno: Catalogo | null;
  estado: EmployeeStatus;
  fechaRegistro: string;
  // Campos de compatibilidad UI (derivados)
  employeeNumber: string;   // = numeroEmpleado
  fullName: string;         // = nombreCompleto
  status: EmployeeStatus;   // = estado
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
  rol: 'SUPERADMIN' | 'ADMIN';
  nombre: string;
  activo: boolean;
}

export type AdminTab = 'dashboard' | 'employees' | 'reports' | 'settings';
export type AppView = 'kiosk' | 'admin' | 'login';
