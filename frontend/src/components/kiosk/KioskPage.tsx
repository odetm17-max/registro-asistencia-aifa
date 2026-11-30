import { useEffect, useState } from 'react';
import {
  addAttendanceRecord,
  fetchDailyLogsFromBackend,
  syncEmployeeByNumberFromBackend,
} from '../../services/mockStorageService';
import type { AttendanceRecord, Employee, EventType } from '../../types';
import { useServerClock } from '../../hooks/useServerClock';
import { apiReconocerRostro } from '../../services/apiClient';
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

    try {
      const recognition = await apiReconocerRostro(photoUrl);
      if (!recognition.matched) {
        setCapturedPhoto(photoUrl);
        setCapturedEmployee(null);
        setCaptureMissed(true);
        setCaptureMessage('No se reconoció el rostro. Verifique que el empleado tenga una foto registrada e intente nuevamente.');
        return;
      }

      if (!recognition.numero_empleado) {
        throw new Error('El servicio facial encontró una coincidencia, pero no devolvió el número de empleado.');
      }

      const employee = await syncEmployeeByNumberFromBackend(
        recognition.numero_empleado,
      );
      if (!employee) {
        setCapturedPhoto(photoUrl);
        setCapturedEmployee(null);
        setCaptureMissed(true);
        setCaptureMessage('El rostro coincide con una foto registrada, pero el empleado no existe en el directorio de Express.');
        return;
      }
      if (employee.status !== 'ACTIVO') {
        setCapturedPhoto(photoUrl);
        setCapturedEmployee(employee);
        setCaptureMissed(false);
        return;
      }

      const { records, nextEvent } = await fetchDailyLogsFromBackend(
        employee.employeeNumber,
        clock.dateStr,
      );
      if (!nextEvent) {
        setCapturedEmployee(null);
        setCapturedPhoto(null);
        setCaptureMissed(false);
        setCaptureMessage(null);
        setReceipt({
          employee,
          eventType: null,
          savedRecord: null,
          dailyLogs: records,
          nextEvent: null,
          message: null,
        });
        return;
      }

      // Express decide el tipo, la puntualidad (turno real) y la fecha/hora (zona MX).
      const { record: savedRecord, nextEvent: nextFromSave } = await addAttendanceRecord({
        employee,
        eventType: nextEvent,
        photoBase64: photoUrl,
      });

      let updatedLogs = [...records, savedRecord];
      let followingEvent: EventType | null = nextFromSave;
      let refreshMessage: string | null = null;
      try {
        const refreshed = await fetchDailyLogsFromBackend(
          employee.employeeNumber,
          savedRecord.date || clock.dateStr,
        );
        updatedLogs = refreshed.records;
        followingEvent = refreshed.nextEvent;
      } catch {
        refreshMessage =
          'El evento se guardó, pero no se pudo volver a consultar el progreso del día.';
      }

      setCapturedEmployee(null);
      setCapturedPhoto(null);
      setCaptureMissed(false);
      setCaptureMessage(null);
      setReceipt({
        employee,
        eventType: savedRecord.eventType,
        savedRecord:
          updatedLogs.find((log) => log.id === savedRecord.id) ?? savedRecord,
        dailyLogs: updatedLogs,
        nextEvent: followingEvent,
        message: refreshMessage,
      });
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
