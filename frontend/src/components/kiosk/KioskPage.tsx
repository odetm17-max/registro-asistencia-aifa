import { useEffect, useMemo, useState } from 'react';
import {
  addAttendanceRecord,
  evaluatePunctuality,
  getDailyLogs,
  getEmployees,
  getNextEventType,
  syncEmployeesFromBackend,
  syncDailyLogsFromBackend,
} from '../../services/mockStorageService';
import type { Employee, EventType } from '../../types';
import { useServerClock } from '../../hooks/useServerClock';
import { createRecordId } from '../../utils/recordId';
import { apiReconocerRostro } from '../../services/apiClient';
import { BrandLogo } from '../BrandLogo';
import { WebcamCapture } from './WebcamCapture';
import { ShiftCompletedView } from './ShiftCompletedView';

export function KioskPage() {
  const clock = useServerClock();
  const [employees, setEmployees] = useState(getEmployees);
  const [stage, setStage] = useState<'camera' | 'completed'>('camera');
  const [capturedEmployee, setCapturedEmployee] = useState<Employee | null>(null);
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);
  const [captureMissed, setCaptureMissed] = useState(false);
  const [captureMessage, setCaptureMessage] = useState<string | null>(null);
  const [logsVersion, setLogsVersion] = useState(0);

  // Sincronizar todo el padrón para validar el estado actual al reconocer un rostro.
  useEffect(() => {
    void syncEmployeesFromBackend().then((allEmployees) => {
      if (allEmployees.length > 0) {
        setEmployees(allEmployees);
      }
    });
  }, []);

  // Al seleccionar un empleado, consultar sus eventos reales del servidor para el día de hoy
  useEffect(() => {
    if (capturedEmployee) {
      void syncDailyLogsFromBackend(capturedEmployee.employeeNumber).then(() => {
        setLogsVersion((v) => v + 1);
      });
    }
  }, [capturedEmployee]);

  const dailyLogs = useMemo(
    () =>
      capturedEmployee && stage === 'camera'
        ? getDailyLogs(capturedEmployee.employeeNumber, clock.dateStr)
        : [],
    [capturedEmployee, clock.dateStr, stage, logsVersion],
  );

  const nextEvent = useMemo(
    () =>
      capturedEmployee && capturedEmployee.status === 'ACTIVO' && !captureMissed
        ? getNextEventType(capturedEmployee.employeeNumber, clock.dateStr)
        : null,
    [capturedEmployee, captureMissed, clock.dateStr, logsVersion],
  );

  const handleCapture = async (photoUrl: string) => {
    setCaptureMessage(null);

    try {
      const recognition = await apiReconocerRostro(photoUrl);
      if (!recognition.matched) {
        setCapturedPhoto(photoUrl);
        setCapturedEmployee(null);
        setCaptureMissed(true);
        setCaptureMessage('No se reconoció el rostro. Verifique que el empleado tenga una foto registrada e intente nuevamente.');
        return;
      }

      if (!recognition.numero_empleado || !recognition.nombre) {
        throw new Error('El servicio facial encontró una coincidencia, pero no devolvió los datos del empleado.');
      }

      const employee = employees.find(
        (candidate) => candidate.employeeNumber === recognition.numero_empleado,
      );
      if (!employee) {
        setCapturedPhoto(photoUrl);
        setCapturedEmployee(null);
        setCaptureMissed(true);
        setCaptureMessage('El rostro coincide con una foto registrada, pero el empleado no figura en el directorio de Express.');
        return;
      }
      setCapturedPhoto(photoUrl);
      setCapturedEmployee(employee);
      setCaptureMissed(false);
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

  const handleSave = async (photoUrl: string, eventType: EventType) => {
    if (!capturedEmployee || capturedEmployee.status !== 'ACTIVO' || captureMissed) {
      return;
    }

    const punctuality = evaluatePunctuality(eventType, clock.timeStr);
    await addAttendanceRecord({
      id: createRecordId(clock.dateStr, clock.timeStr),
      employeeNumber: capturedEmployee.employeeNumber,
      employeeName: capturedEmployee.fullName,
      eventType,
      date: clock.dateStr,
      time: clock.timeStr,
      timestamp: clock.now.getTime(),
      sede: capturedEmployee.sede,
      area: capturedEmployee.area,
      fotografiaId: null,
      photoUrl,
      punctualityStatus: punctuality.status,
      lateMinutes: punctuality.lateMinutes,
    });

    const remaining = getNextEventType(
      capturedEmployee.employeeNumber,
      clock.dateStr,
    );
    setLogsVersion((v) => v + 1);
    setCapturedPhoto(null);
    setCaptureMissed(false);
    setCaptureMessage(null);
    if (!remaining) setStage('completed');
  };

  const handleRestart = () => {
    setStage('camera');
    setCapturedEmployee(null);
    setCapturedPhoto(null);
    setCaptureMissed(false);
    setCaptureMessage(null);
    setLogsVersion((v) => v + 1);
  };

  return (
    <div className="kiosk-page">
      <header className="kiosk-top">
        <BrandLogo inverse className="h-8 md:h-10" />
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
        {stage === 'camera' && (
          <WebcamCapture
            clock={clock}
            capturedEmployee={capturedEmployee}
            capturedPhoto={capturedPhoto}
            captureMissed={captureMissed}
            captureMessage={captureMessage}
            dailyLogs={dailyLogs}
            nextEvent={nextEvent}
            onCapture={handleCapture}
            onRetake={handleRetake}
            onSave={handleSave}
          />
        )}

        {stage === 'completed' && capturedEmployee && (
          <ShiftCompletedView
            employeeName={capturedEmployee.fullName}
            onRestart={handleRestart}
          />
        )}
      </main>

      <footer className="kiosk-footer">
        Sistema Web de Registro de Asistencia · Carga-Aerea.com
      </footer>
    </div>
  );
}
