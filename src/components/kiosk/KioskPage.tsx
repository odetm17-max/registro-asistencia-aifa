import { useEffect, useMemo, useState } from 'react';
import {
  addAttendanceRecord,
  evaluatePunctuality,
  getDailyLogs,
  getEmployees,
  getNextEventType,
  syncActiveEmployeesFromBackend,
  syncDailyLogsFromBackend,
} from '../../services/mockStorageService';
import type { Employee, EventType } from '../../types';
import { useServerClock } from '../../hooks/useServerClock';
import { createRecordId } from '../../utils/recordId';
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
  const [logsVersion, setLogsVersion] = useState(0);

  // Sincronizar empleados activos del servidor al montar el kiosco
  useEffect(() => {
    void syncActiveEmployeesFromBackend().then((active) => {
      if (active && active.length > 0) {
        setEmployees(getEmployees());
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

  const handleCapture = (employee: Employee | null, photoUrl: string) => {
    setCapturedEmployee(employee);
    setCapturedPhoto(photoUrl);
    setCaptureMissed(!employee || employee.status === 'INACTIVO');
  };

  const handleRetake = () => {
    setCapturedEmployee(null);
    setCapturedPhoto(null);
    setCaptureMissed(false);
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
    if (!remaining) setStage('completed');
  };

  const handleRestart = () => {
    setStage('camera');
    setCapturedEmployee(null);
    setCapturedPhoto(null);
    setCaptureMissed(false);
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
            employees={employees}
            clock={clock}
            capturedEmployee={capturedEmployee}
            capturedPhoto={capturedPhoto}
            captureMissed={captureMissed}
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
