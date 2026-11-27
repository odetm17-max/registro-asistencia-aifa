import { CheckCircle2 } from 'lucide-react';
import type { AttendanceRecord, Employee, EventType } from '../../types';

interface AttendanceReceiptProps {
  employee: Employee;
  eventType: EventType | null;
  dailyLogs: AttendanceRecord[];
  nextEvent: EventType | null;
  message: string | null;
}

export function AttendanceReceipt({
  employee,
  eventType,
  dailyLogs,
  nextEvent,
  message,
}: AttendanceReceiptProps) {
  return (
    <div className="success-card animate-scale-in" role="status">
      <div className="success-icon">
        <CheckCircle2 size={40} />
      </div>
      <h2 className="success-title">
        {eventType ? 'Asistencia registrada' : 'Jornada completada'}
      </h2>
      <p className="success-text">
        <strong>{employee.fullName}</strong> · No. {employee.employeeNumber}
      </p>
      {eventType && (
        <div className="success-events">
          Evento registrado: {eventType}
        </div>
      )}

      <div className="kiosk-logs">
        <h3 className="kiosk-logs-title">
          Progreso de hoy ({dailyLogs.length}/4)
        </h3>
        <ul className="kiosk-logs-list">
          {dailyLogs.map((log) => (
            <li key={log.id} className="kiosk-log-item">
              <span className="kiosk-log-event">
                <CheckCircle2 size={18} className="kiosk-log-check" />
                {log.eventType}
              </span>
              <span className="kiosk-log-time">{log.time}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="success-text">
        {nextEvent ? `Siguiente evento: ${nextEvent}` : 'Los 4 eventos del día están completos.'}
      </p>
      {message && (
        <div className="alert-banner" role="alert">
          {message}
        </div>
      )}
      <p className="success-text">La terminal volverá a la cámara automáticamente.</p>
    </div>
  );
}
