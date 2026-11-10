import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, Save, UserPlus, X } from 'lucide-react';
import type { Employee, EmployeeStatus } from '../../types';

export interface EmployeeDraft {
  employeeNumber: string;
  fullName: string;
  sede: string;
  area: string;
  status: EmployeeStatus;
}

interface EmployeeFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialDraft?: EmployeeDraft | null;
  existingEmployees: Employee[];
  onClose: () => void;
  onSave: (draft: EmployeeDraft) => void;
}

const EMPTY_DRAFT: EmployeeDraft = {
  employeeNumber: '',
  fullName: '',
  sede: 'Sede Central',
  area: 'Área de Prueba',
  status: 'ACTIVO',
};

export function EmployeeFormModal({
  open,
  mode,
  initialDraft,
  existingEmployees,
  onClose,
  onSave,
}: EmployeeFormModalProps) {
  const [draft, setDraft] = useState<EmployeeDraft>(EMPTY_DRAFT);

  useEffect(() => {
    if (open) {
      setDraft(initialDraft ?? EMPTY_DRAFT);
    }
  }, [open, initialDraft]);

  if (!open) return null;

  const numberExists = existingEmployees.some(
    (e) =>
      e.employeeNumber === draft.employeeNumber.trim() &&
      mode === 'create',
  );

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.employeeNumber.trim() || !draft.fullName.trim()) return;
    onSave({
      ...draft,
      employeeNumber: draft.employeeNumber.trim(),
      fullName: draft.fullName.trim(),
      sede: draft.sede.trim() || 'Sede Central',
      area: draft.area.trim() || 'Sin área',
    });
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 bg-cargo-card px-4 py-3.5 text-base text-slate-900 outline-none transition focus:border-cargo-navy focus:ring-2 focus:ring-cargo-navy/20';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-scale-in w-full max-w-md rounded-2xl bg-cargo-card p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="flex items-center gap-2.5 font-display text-xl font-bold text-slate-900">
              <UserPlus size={22} className="text-cargo-navy" />
              {mode === 'create' ? 'Registrar nuevo empleado' : 'Editar empleado'}
            </h3>
            <p className="mt-1.5 text-sm text-slate-500">
              {mode === 'create'
                ? 'Alta de personal · RN-01.3 (si el número ya existe, se actualiza sin borrar asistencias)'
                : 'Actualización de datos del personal'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500">
              Número de empleado *
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={draft.employeeNumber}
              onChange={(e) =>
                setDraft({ ...draft, employeeNumber: e.target.value.replace(/\D/g, '') })
              }
              placeholder="Ej. 12345"
              className={`${inputClass} font-mono tracking-widest ${mode === 'edit' ? 'bg-slate-100' : ''}`}
              readOnly={mode === 'edit'}
            />
            {numberExists && (
              <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                El número ya existe: al guardar se actualizarán Nombre, Sede y Área
                conservando su historial de asistencias.
              </p>
            )}
          </div>
          <div>
            <label className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500">
              Nombre completo *
            </label>
            <input
              type="text"
              value={draft.fullName}
              onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
              placeholder="Nombre y apellidos"
              className={inputClass}
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500">
                Sede
              </label>
              <input
                type="text"
                value={draft.sede}
                onChange={(e) => setDraft({ ...draft, sede: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500">
                Área
              </label>
              <input
                type="text"
                value={draft.area}
                onChange={(e) => setDraft({ ...draft, area: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>
          <div>
            <label className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500">
              Estado
            </label>
            <div className="flex gap-2">
              {(['ACTIVO', 'INACTIVO'] as EmployeeStatus[]).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setDraft({ ...draft, status })}
                  className={`flex-1 rounded-lg border px-3 py-2.5 text-xs font-bold transition ${
                    draft.status === status
                      ? status === 'ACTIVO'
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                        : 'border-cargo-red bg-cargo-red-soft text-cargo-red'
                      : 'border-slate-300 text-slate-500 hover:border-slate-400'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-slate-300 px-4 py-3.5 text-base font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-cargo-navy px-4 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-cargo-navy-hover active:scale-[0.98]"
            >
              <Save size={18} />
              {mode === 'create' ? 'Registrar empleado' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
