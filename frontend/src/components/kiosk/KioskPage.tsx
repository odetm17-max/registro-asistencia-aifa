import { useEffect, useState } from 'react';
import type { AttendanceRecord, Employee, EventType } from '../../types';
import { useServerClock } from '../../hooks/useServerClock';
import { apiMarkAttendanceByFace } from '../../services/apiClient';
import { BrandLogo } from '../BrandLogo';
import { AttendanceReceipt } from './AttendanceReceipt';
import { WebcamCapture } from './WebcamCapture';

interface ReceiptState {
  employee: Employee;
  eventType: EventType | null;
  /** Registro que Express acaba de guardar (puntualidad y fecha del servidor). */
  savedRecord: AttendanceRecord | null;
  dailyLogs: AttendanceRecord[];
  nextEvent: EventType | null;
  message: string | null;
}

export function KioskPage() {
  const clock = useServerClock();
  const [capturedEmployee, setCapturedEmployee] = useState<Employee | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [captureMissed, setCaptureMissed] = useState(false);
  const [captureMessage, setCaptureMessage] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<ReceiptState | null>(null);

  useEffect(() => {
    if (!receipt) return;
    const timer = window.setTimeout(() => setReceipt(null), 4500);
    return () => window.clearTimeout(timer);
  }, [receipt]);

  const handleCapture = async (photoUrl: string) => {
    setCaptureMessage(null);
    setReceipt(null);

    // Un solo paso en el servidor: Express valida la foto, la reconoce en el
    // servicio facial y registra el siguiente evento del empleado RECONOCIDO.
    // El Kiosco nunca indica a quién marcar ni consulta el padrón.
    try {
      const result = await apiMarkAttendanceByFace(photoUrl);
      switch (result.status) {
        case 'REGISTRADO':
          setCapturedEmployee(null);
          setCapturedPhoto(null);
          setCaptureMissed(false);
          setReceipt({
            employee: result.employee,
            eventType: result.record.eventType,
            savedRecord:
              result.dailyLogs.find((log) => log.id === result.record.id) ?? result.record,
            dailyLogs: result.dailyLogs.length ? result.dailyLogs : [result.record],
            nextEvent: result.nextEvent,
            message: null,
          });
          return;
        case 'JORNADA_COMPLETADA':
          setCapturedEmployee(null);
          setCapturedPhoto(null);
          setCaptureMissed(false);
          setReceipt({
            employee: result.employee,
            eventType: null,
            savedRecord: null,
            dailyLogs: result.dailyLogs,
            nextEvent: null,
            message: null,
          });
          return;
        case 'INACTIVO':
          setCapturedPhoto(photoUrl);
          setCapturedEmployee(result.employee);
          setCaptureMissed(false);
          return;
        default:
          setCapturedPhoto(photoUrl);
          setCapturedEmployee(null);
          setCaptureMissed(true);
          setCaptureMessage(result.message);
      }
    } catch (error) {
      setCapturedPhoto(photoUrl);
      setCapturedEmployee(null);
      setCaptureMissed(true);
      setCaptureMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo completar el reconocimiento facial. Intente nuevamente.',
      );
    }
  };

  const handleRetake = () => {
    setCapturedEmployee(null);
    setCapturedPhoto(null);
    setCaptureMissed(false);
    setCaptureMessage(null);
  };

  return (
    <div className="kiosk-page">
      <header className="kiosk-top">
        <BrandLogo className="h-8 md:h-9" wrapperClassName="kiosk-logo" />
        <div className="kiosk-top-right">
          <div className="kiosk-clock">
            <p className="kiosk-clock-label">Fecha y hora del servidor</p>
            <p className="kiosk-clock-time">
              {clock.full} · {clock.time12}
            </p>
          </div>
        </div>
      </header>

      <main className="kiosk-main">
        {receipt ? (
          <AttendanceReceipt {...receipt} />
        ) : (
          <WebcamCapture
            clock={clock}
            capturedEmployee={capturedEmployee}
            capturedPhoto={capturedPhoto}
            captureMissed={captureMissed}
            captureMessage={captureMessage}
            onCapture={handleCapture}
            onRetake={handleRetake}
          />
        )}
      </main>

      <footer className="kiosk-footer">
        Sistema Web de Registro de Asistencia · Carga-Aerea.com
      </footer>
    </div>
  );
}
