import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Filter, Search, UserPlus } from 'lucide-react';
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
import { EmployeeCrudTable } from './EmployeeCrudTable';
import { EmployeeFormModal, type EmployeeDraft } from './EmployeeFormModal';
import { ExcelImportModal } from './ExcelImportModal';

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

  const handleSave = async (
    draft: EmployeeDraft,
    photo?: string | File,
  ): Promise<string | null> => {
    const mode = formState.mode;
    const original = employees.find((e) => e.employeeNumber === draft.employeeNumber);
    await saveEmployee({
      id: original?.id ?? '',
      registeredAt: original?.registeredAt ?? new Date().toISOString(),
      ...draft,
    });
    refresh();

    if (photo) {
      try {
        await apiRegistrarFotoBiometrica({
          nombre: draft.fullName,
          numeroEmpleado: draft.employeeNumber,
          area: draft.area,
          sede: draft.sede,
          estado: draft.status,
          fotoBase64: photo,
        });
      } catch (error) {
        return `Empleado guardado correctamente en Express, pero no se pudo registrar la foto facial: ${
          error instanceof Error ? error.message : 'Error desconocido del servicio facial.'
        }`;
      }
    }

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

  const handleToggleStatus = async (employeeNumber: string) => {
    const updated = await toggleEmployeeStatus(employeeNumber);
    refresh();
    if (updated) {
      notify(
        true,
        updated.status === 'ACTIVO'
          ? `${updated.fullName} ahora se encuentra ACTIVO y puede registrar asistencia.`
          : `${updated.fullName} se encuentra INACTIVO; no podrá registrar asistencia.`,
      );
    }
  };

  const handleDelete = async (employee: Employee) => {
    const confirmed = window.confirm(
      `¿Eliminar a ${employee.fullName} (${employee.employeeNumber}) del directorio?\n\n` +
        'Sus marcajes históricos se conservarán en Reportes para auditoría.',
    );
    if (!confirmed) return;
    const ok = await deleteEmployee(employee.employeeNumber);
    if (ok) {
      refresh();
      notify(
        true,
        `Empleado ${employee.fullName} eliminado del directorio. Sus marcajes se conservan en auditoría.`,
      );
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
        <div className={`admin-flash animate-fade-in ${flash.ok ? 'ok' : 'err'}`}>
          <CheckCircle2 size={16} />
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
