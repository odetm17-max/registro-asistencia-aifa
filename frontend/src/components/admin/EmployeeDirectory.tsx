import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Filter, Search, UserPlus } from 'lucide-react';
import type { Employee } from '../../types';
import {
  bulkImportExcel,
  deleteEmployee,
  getAreas,
  getEmployees,
  getSedes,
  saveEmployee,
  syncEmployeesFromBackend,
  toggleEmployeeStatus,
} from '../../services/mockStorageService';
import { apiRegistrarFotoBiometrica } from '../../services/apiClient';
import { KIOSK_URL } from '../../admin/config';
import { buildKioskEnrollmentUrl, readEnrollmentResult } from '../../utils/facialEnrollment';
import { EmployeeCrudTable } from './EmployeeCrudTable';
import { EmployeeFormModal, type EmployeeDraft } from './EmployeeFormModal';
import { ExcelImportModal } from './ExcelImportModal';
import { ReasonPromptModal } from './ReasonPromptModal';

export function EmployeeDirectory() {
  const [version, setVersion] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [sedeFilter, setSedeFilter] = useState('TODAS');
  const [areaFilter, setAreaFilter] = useState('TODAS');
  const [statusFilter, setStatusFilter] = useState<'TODOS' | 'ACTIVO' | 'INACTIVO'>('TODOS');
  const [formState, setFormState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    draft: EmployeeDraft | null;
  }>({ open: false, mode: 'create', draft: null });
  const [importOpen, setImportOpen] = useState(false);
  // Acción auditada que requiere motivo (desactivar o eliminar)
  const [reasonDialog, setReasonDialog] = useState<{
    kind: 'deactivate' | 'delete';
    employee: Employee;
  } | null>(null);
  const [flash, setFlash] = useState<{
    ok: boolean;
    message: string;
    action?: 'open-kiosk';
  } | null>(null);
  const flashTimer = useRef<number | null>(null);

  const employees = useMemo(
    () => getEmployees(),
    [version],
  );
  const sedes = useMemo(
    () => getSedes(),
    [version],
  );
  const areas = useMemo(
    () => getAreas(),
    [version],
  );

  const notify = (
    ok: boolean,
    message: string,
    action?: 'open-kiosk',
  ) => {
    if (flashTimer.current !== null) {
      window.clearTimeout(flashTimer.current);
      flashTimer.current = null;
    }
    setFlash({ ok, message, action });
    if (!action) {
      flashTimer.current = window.setTimeout(() => {
        setFlash(null);
        flashTimer.current = null;
      }, 3500);
    }
  };

  const refresh = () => setVersion((v) => v + 1);

  useEffect(() => {
    void syncEmployeesFromBackend().then(() => refresh());
  }, []);

  // Regreso desde el Kiosco (modo registro facial): mostrar el resultado y limpiar la URL
  useEffect(() => {
    const { result, cleanUrl } = readEnrollmentResult(window.location.href);
    if (!result) return;
    window.history.replaceState(null, '', cleanUrl);
    if (result.outcome === 'completado') {
      notify(
        true,
        `Empleado ${result.employeeNumber}: rostro base registrado con ${result.captures} capturas. Ya puede marcar asistencia en el Kiosco.`,
      );
    } else {
      notify(
        false,
        `Registro facial del empleado ${result.employeeNumber} cancelado${
          result.captures > 0
            ? `; se conservan ${result.captures} captura(s) ya guardadas en el servicio facial.`
            : ' sin capturas guardadas.'
        }`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return employees
      .filter((e) => sedeFilter === 'TODAS' || e.sede === sedeFilter)
      .filter((e) => areaFilter === 'TODAS' || e.area === areaFilter)
      .filter((e) => statusFilter === 'TODOS' || e.status === statusFilter)
      .filter(
        (e) =>
          !q ||
          `${e.fullName} ${e.employeeNumber} ${e.sede} ${e.area}`
            .toLowerCase()
            .includes(q),
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [employees, searchQuery, sedeFilter, areaFilter, statusFilter]);

  /**
   * POST/PUT del empleado en Express y, si se adjuntó archivo, su foto en el
   * servicio facial. Compartido por "Registrar empleado" y "Registrar rostro en Kiosco".
   */
  const persistEmployee = async (
    draft: EmployeeDraft,
    photo?: File,
  ): Promise<{ saved: Employee; photoError: string | null }> => {
    const original = employees.find((e) => e.employeeNumber === draft.employeeNumber);
    const saved = await saveEmployee({
      id: original?.id ?? '',
      registeredAt: original?.registeredAt ?? new Date().toISOString(),
      ...draft,
    });
    refresh();

    if (photo) {
      try {
        // FastAPI exige sede/área como texto (las valida y luego usa las de
        // PostgreSQL); se envía el nombre confirmado por Express.
        await apiRegistrarFotoBiometrica({
          nombre: saved.fullName,
          numeroEmpleado: saved.employeeNumber,
          area: saved.area || 'Sin asignar',
          sede: saved.sede || 'Sin asignar',
          estado: saved.status,
          fotoBase64: photo,
        });
      } catch (error) {
        return {
          saved,
          photoError: `Empleado guardado correctamente en Express, pero no se pudo registrar la foto facial: ${
            error instanceof Error ? error.message : 'Error desconocido del servicio facial.'
          }`,
        };
      }
    }
    return { saved, photoError: null };
  };

  /** Guarda primero en PostgreSQL y abre el Kiosco en modo registro facial (misma pestaña). */
  const handleEnrollInKiosk = async (
    draft: EmployeeDraft,
    photo?: File,
  ): Promise<string | null> => {
    const { saved, photoError } = await persistEmployee(draft, photo);
    if (photoError) return photoError;

    const returnUrl = new URL(window.location.href);
    returnUrl.searchParams.set('tab', 'employees');
    window.location.assign(
      buildKioskEnrollmentUrl(KIOSK_URL, saved.employeeNumber, returnUrl.toString()),
    );
    return null;
  };

  const handleSave = async (
    draft: EmployeeDraft,
    photo?: File,
  ): Promise<string | null> => {
    const mode = formState.mode;
    const original = employees.find((e) => e.employeeNumber === draft.employeeNumber);
    const { photoError } = await persistEmployee(draft, photo);
    if (photoError) return photoError;

    notify(
      true,
      `${mode === 'edit' || original
        ? `Empleado ${draft.employeeNumber} actualizado correctamente`
        : `Empleado ${draft.fullName} registrado con el número ${draft.employeeNumber}`}${
        photo ? ' y fotografía facial registrada.' : '.'
      }`,
      mode === 'create' && !original ? 'open-kiosk' : undefined,
    );
    return null;
  };

  const errorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

  const handleToggleStatus = async (employeeNumber: string) => {
    const employee = employees.find((e) => e.employeeNumber === employeeNumber);
    if (!employee) return;
    // Desactivar es una baja lógica: se pide el motivo antes de llamar a Express.
    if (employee.status === 'ACTIVO') {
      setReasonDialog({ kind: 'deactivate', employee });
      return;
    }
    try {
      const updated = await toggleEmployeeStatus(employeeNumber);
      refresh();
      if (updated) {
        notify(true, `${updated.fullName} ahora se encuentra ACTIVO y puede registrar asistencia.`);
      }
    } catch (error) {
      notify(false, errorMessage(error, 'No se pudo reactivar al empleado.'));
    }
  };

  const handleDelete = (employee: Employee) => {
    setReasonDialog({ kind: 'delete', employee });
  };

  const confirmReasonDialog = async (motivo: string): Promise<string | null> => {
    if (!reasonDialog) return null;
    const { kind, employee } = reasonDialog;
    try {
      if (kind === 'deactivate') {
        const updated = await toggleEmployeeStatus(employee.employeeNumber, motivo);
        notify(
          true,
          `${updated?.fullName ?? employee.fullName} se encuentra INACTIVO; no podrá registrar asistencia.`,
        );
      } else {
        const result = await deleteEmployee(employee.employeeNumber, motivo);
        notify(
          true,
          result.tipo === 'BAJA_LOGICA'
            ? `${employee.fullName} tiene historial de asistencias: se dio de baja (INACTIVO) y sus marcajes se conservan para auditoría.`
            : `Empleado ${employee.fullName} eliminado del padrón (no tenía asistencias registradas).`,
        );
      }
      setReasonDialog(null);
      refresh();
      return null;
    } catch (error) {
      return errorMessage(error, 'Express rechazó la operación.');
    }
  };

  const handleImport = (rows: Partial<Employee>[]) => {
    const result = bulkImportExcel(rows);
    refresh();
    setImportOpen(false);
    notify(
      true,
      `Importación completada: ${result.created} altas y ${result.updated} actualizaciones.`,
    );
  };

  return (
    <div className="admin-stack">
      {flash && (
        <div
          className={`admin-flash animate-fade-in ${flash.ok ? 'ok' : 'err'}`}
          role={flash.ok ? 'status' : 'alert'}
        >
          {flash.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          {flash.message}
          {flash.action === 'open-kiosk' && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                window.open(KIOSK_URL, '_blank', 'noopener,noreferrer');
                setFlash(null);
              }}
            >
              Abrir kiosco para reconocimiento
            </button>
          )}
        </div>
      )}

      <div className="toolbar">
        <div className="search-field">
          <Search size={15} className="search-icon" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nombre, número, sede o área..."
            className="search-input"
          />
        </div>
        <div className="toolbar-filters">
          <Filter size={14} className="toolbar-filter-icon" />
          <select
            value={sedeFilter}
            onChange={(e) => setSedeFilter(e.target.value)}
            aria-label="Filtrar por sede"
            className="filter-select"
          >
            <option value="TODAS">Todas las sedes</option>
            {sedes.map((sede) => (
              <option key={sede} value={sede}>
                {sede}
              </option>
            ))}
          </select>
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            aria-label="Filtrar por área"
            className="filter-select"
          >
            <option value="TODAS">Todas las áreas</option>
            {areas.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            aria-label="Filtrar por estado"
            className="filter-select"
          >
            <option value="TODOS">Estado: todos</option>
            <option value="ACTIVO">ACTIVO</option>
            <option value="INACTIVO">INACTIVO</option>
          </select>
        </div>
        <div className="toolbar-actions">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="btn btn-outline btn-md"
          >
            <FileSpreadsheet size={15} />
            Importar Excel
          </button>
          <button
            type="button"
            onClick={() => setFormState({ open: true, mode: 'create', draft: null })}
            className="btn btn-primary btn-md"
          >
            <UserPlus size={15} />
            Agregar empleado
          </button>
        </div>
      </div>

      <p className="table-meta">
        Mostrando {filteredEmployees.length} de {employees.length} empleados
        registrados
      </p>

      <EmployeeCrudTable
        employees={filteredEmployees}
        onToggleStatus={handleToggleStatus}
        onEdit={(employee) =>
          setFormState({
            open: true,
            mode: 'edit',
            draft: {
              employeeNumber: employee.employeeNumber,
              fullName: employee.fullName,
              sede: employee.sede,
              area: employee.area,
              turno: employee.turno ?? null,
              // IDs reales del backend: se reenvían sin cambios si el usuario no
              // toca el select (undefined en caché antigua = "no cambiar").
              sedeId: employee.sedeId,
              areaId: employee.areaId,
              turnoId: employee.turnoId,
              status: employee.status,
            },
          })
        }
        onDelete={handleDelete}
      />

      {formState.open && (
        <EmployeeFormModal
          open={formState.open}
          mode={formState.mode}
          initialDraft={formState.draft}
          existingEmployees={employees}
          onClose={() => setFormState({ open: false, mode: 'create', draft: null })}
          onSave={handleSave}
          onEnrollInKiosk={handleEnrollInKiosk}
        />
      )}

      {reasonDialog && (
        <ReasonPromptModal
          danger
          title={
            reasonDialog.kind === 'deactivate'
              ? 'Dar de baja (desactivar) empleado'
              : 'Eliminar empleado'
          }
          description={
            reasonDialog.kind === 'deactivate' ? (
              <>
                <strong>{reasonDialog.employee.fullName}</strong> (No.{' '}
                {reasonDialog.employee.employeeNumber}) quedará INACTIVO y no podrá
                registrar asistencia. Se guardarán la fecha y el motivo de la baja.
              </>
            ) : (
              <>
                Si <strong>{reasonDialog.employee.fullName}</strong> tiene asistencias
                registradas, se hará una baja lógica (INACTIVO) y su historial se conserva;
                si no tiene, se eliminará del padrón. El motivo queda en la bitácora.
              </>
            )
          }
          confirmLabel={reasonDialog.kind === 'deactivate' ? 'Desactivar' : 'Eliminar'}
          onCancel={() => setReasonDialog(null)}
          onConfirm={confirmReasonDialog}
        />
      )}

      <ExcelImportModal
        open={importOpen}
        existingEmployees={employees}
        onClose={() => setImportOpen(false)}
        onImport={handleImport}
      />
    </div>
  );
}
