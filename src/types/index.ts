export type EmployeeStatus = 'ACTIVO' | 'INACTIVO';

export type EventType =
  | 'ENTRADA'
  | 'SALIDA A COMIDA'
  | 'REGRESO DE COMIDA'
  | 'SALIDA';

export type PunctualityStatus = 'A TIEMPO' | 'RETARDO' | 'EN HORARIO';

export interface Employee {
  id: string;
  employeeNumber: string;
  fullName: string;
  sede: string;
  area: string;
  status: EmployeeStatus;
  registeredAt: string;
  referencePhotoUrl?: string;
}

export interface AttendanceRecord {
  id: string;
  employeeNumber: string;
  employeeName: string;
  eventType: EventType;
  date: string;
  time: string;
  timestamp: number;
  photoUrl: string;
  punctualityStatus: PunctualityStatus;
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
}

export type AdminTab = 'dashboard' | 'employees' | 'reports' | 'settings';

export type AppView = 'kiosk' | 'admin' | 'login';
