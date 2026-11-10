import { useMemo, useState } from 'react';
import { AlertTriangle, ShieldCheck, UserPlus } from 'lucide-react';
import type { AdminTab, Employee, EventType } from '../../types';
import {
  addAttendanceRecord,
  getDailyLogs,
  getEmployeeByNumber,
  getEmployees,
  getNextEventType,
  saveEmployee,
} from '../../services/mockStorageService';
import { useServerClock } from '../../hooks/useServerClock';
import { createRecordId } from '../../utils/exportUtils';
import { BrandLogo } from '../BrandLogo';
import { EmployeeSearch } from './EmployeeSearch';
import { InactiveAlert } from './InactiveAlert';
import { WebcamCapture } from './WebcamCapture';
import { ShiftCompletedView } from './ShiftCompletedView';
import { EmployeeFormModal, type EmployeeDraft } from '../admin/EmployeeFormModal';

interface KioskPageProps {
  onGoToAdmin: (tab?: AdminTab) => void;
}

export function KioskPage({ onGoToAdmin }: KioskPageProps) {
  const clock = useServerClock();
  const [searchValue, setSearchValue] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [stage, setStage] = useState<'search' | 'webcam' | 'completed'>('search');
  const [logsVersion, setLogsVersion] = useState(0);
  const [registerModalOpen, setRegisterModalOpen] = useState(false);

  const dailyLogs = useMemo(
    () => (employee ? getDailyLogs(employee.employeeNumber, clock.dateStr) : []),
    [employee, clock.dateStr, logsVersion],
  );

  const nextEvent = useMemo(
    () =>
      employee && stage === 'webcam'
        ? getNextEventType(employee.employeeNumber, clock.dateStr)
        : null,
    [employee, stage, clock.dateStr, logsVersion],
  );

  const handleSearch = () => {
    const found = getEmployeeByNumber(searchValue);
    if (!found) {
      setNotFound(true);
      setEmployee(null);
      setStage('search');
      return;
    }
    setNotFound(false);
    setEmployee(found);
    setStage(found.status === 'ACTIVO' ? 'webcam' : 'search');
  };

  const handleRegisterNew = () => {
    setRegisterModalOpen(true);
  };

  const handleRegisterSave = (draft: EmployeeDraft) => {
    const saved = saveEmployee({
      id: '',
      registeredAt: new Date().toISOString(),
      ...draft,
      status: 'ACTIVO',
    });
    setRegisterModalOpen(false);
    setNotFound(false);
    setEmployee(saved);
    setStage('webcam');
  };

  const handleSaveAttendance = (photoUrl: string, eventType: EventType) => {
    if (!employee) return;
    addAttendanceRecord({
      id: createRecordId(clock.dateStr, clock.timeStr),
      employeeNumber: employee.employeeNumber,
      employeeName: employee.fullName,
      eventType,
      date: clock.dateStr,
      time: clock.timeStr,
      timestamp: clock.now.getTime(),
      photoUrl,
    });
    setLogsVersion((v) => v + 1);
    const remaining = getNextEventType(employee.employeeNumber, clock.dateStr);
    if (!remaining) {
      setStage('completed');
    }
  };

  const handleRestart = () => {
    setSearchValue('');
    setNotFound(false);
    setEmployee(null);
    setStage('search');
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
          <button
            type="button"
            onClick={() => onGoToAdmin()}
            className="kiosk-admin-btn"
            aria-label="Ir al panel de administración"
          >
            <ShieldCheck size={16} />
            <span>Acceso admin</span>
          </button>
        </div>
      </header>

      <main className="kiosk-main">
        {stage === 'search' && (
          <div className="kiosk-form animate-fade-in">
            <p className="kiosk-eyebrow">Carga-Aerea.com</p>
            <h1 className="kiosk-title">Registro de Asistencia</h1>
            <p className="kiosk-text">
              Ingresa tu número de empleado para iniciar el registro de jornada
              con verificación fotográfica.
            </p>

            <EmployeeSearch
              value={searchValue}
              onChange={(value) => {
                setSearchValue(value);
                setNotFound(false);
              }}
              onSubmit={handleSearch}
            />

            {notFound && (
              <div className="not-found-banner animate-scale-in">
                <div className="not-found-row">
                  <AlertTriangle size={34} className="not-found-icon" />
                  <div>
                    <p className="not-found-title">Empleado no encontrado</p>
                    <p className="not-found-text">
                      Verifique el número de empleado.
                    </p>
                    <button
                      type="button"
                      onClick={handleRegisterNew}
                      className="btn btn-wine btn-lg not-found-btn"
                    >
                      <UserPlus size={20} />
                      Registrar nuevo empleado
                    </button>
                  </div>
                </div>
              </div>
            )}

            {employee && employee.status === 'INACTIVO' && (
              <InactiveAlert
                employeeName={employee.fullName}
                employeeNumber={employee.employeeNumber}
                onContactAdmin={() => onGoToAdmin('employees')}
              />
            )}
          </div>
        )}

        {stage === 'webcam' && employee && (
          <WebcamCapture
            employee={employee}
            nextEvent={nextEvent}
            dailyLogs={dailyLogs}
            clock={clock}
            onSave={handleSaveAttendance}
            onCancel={handleRestart}
          />
        )}

        {stage === 'completed' && employee && (
          <ShiftCompletedView
            employeeName={employee.fullName}
            onRestart={handleRestart}
          />
        )}
      </main>

      <footer className="kiosk-footer">
        Sistema Web de Registro de Asistencia · Carga-Aerea.com
      </footer>

      <EmployeeFormModal
        open={registerModalOpen}
        mode="create"
        initialDraft={{
          employeeNumber: searchValue.trim(),
          fullName: '',
          sede: 'Sede Central',
          area: 'Área de Prueba',
          status: 'ACTIVO',
        }}
        existingEmployees={getEmployees()}
        onClose={() => setRegisterModalOpen(false)}
        onSave={handleRegisterSave}
      />
    </div>
  );
}
