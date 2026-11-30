import { CheckCircle2 } from 'lucide-react';
import {
  EVENT_TYPE_LABELS,
  punctualityLabel,
  type AttendanceRecord,
  type Employee,
  type EventType,
  type PunctualityStatus,
} from '../../types';
import { formatDateEs } from '../../utils/exportUtils';

interface AttendanceReceiptProps {
  employee: Employee;
  eventType: EventType | null;
  /** Registro devuelto por Express para el evento recién guardado. */
  savedRecord: AttendanceRecord | null;
  dailyLogs: AttendanceRecord[];
  nextEvent: EventType | null;
  message: string | null;
}

function punctualityClass(status: PunctualityStatus): string {
  if (status === 'RETARDO' || status === 'SALIDA_ANTICIPADA') return 'punct-badge punct-late';
  if (status === 'A_TIEMPO') return 'punct-badge punct-ontime';
  return 'punct-badge punct-neutral';
}

export function AttendanceReceipt({
  employee,
  eventType,
  savedRecord,
  dailyLogs,
  nextEvent,
  message,
}: AttendanceReceiptProps) {
  // Fecha de la jornada según el servidor (trigger en America/Mexico_City).
  const journeyDate = savedRecord?.date || dailyLogs[0]?.date || '';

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
      {journeyDate && (
        <p className="success-text">Jornada del {formatDateEs(journeyDate)}</p>
      )}
      {eventType && (
        <div className="success-events">
          Evento registrado: {EVENT_TYPE_LABELS[eventType] ?? eventType}
          {savedRecord?.time && ` · ${savedRecord.time}`}
          {savedRecord && (
            <>
              {' · '}
              <span className={punctualityClass(savedRecord.punctualityStatus)}>
                {punctualityLabel(
                  savedRecord.punctualityStatus,
                  savedRecord.lateMinutes,
                  savedRecord.earlyLeaveMinutes,
                )}
              </span>
            </>
          )}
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
                {EVENT_TYPE_LABELS[log.eventType] ?? log.eventType}
              </span>
              <span className="kiosk-log-time">
                {log.time}
                {log.punctualityStatus !== 'NO_APLICA' && (
                  <>
                    {' '}
                    <span className={punctualityClass(log.punctualityStatus)}>
                      {punctualityLabel(log.punctualityStatus, log.lateMinutes, log.earlyLeaveMinutes)}
                    </span>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <p className="success-text">
        {nextEvent
          ? `Siguiente evento: ${EVENT_TYPE_LABELS[nextEvent] ?? nextEvent}`
          : 'Los 4 eventos del día están completos.'}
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
