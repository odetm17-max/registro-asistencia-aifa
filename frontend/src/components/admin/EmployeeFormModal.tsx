import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Camera,
  LoaderCircle,
  Paperclip,
  RotateCcw,
  Save,
  ScanFace,
  UserPlus,
  X,
} from 'lucide-react';
import type { Catalogo, Employee, EmployeeStatus, TurnoCatalogo } from '../../types';
import { apiGetAreas, apiGetSedes, apiGetTurnos } from '../../services/apiClient';
import { validateEmployeeNumber, validateFullName } from '../../utils/employeeValidation';
import { REASON_MAX, normalizeReason, validateReason } from '../../utils/reasonValidation';

export interface EmployeeDraft {
  employeeNumber: string;
  fullName: string;
  /** Nombre visible del catálogo (para la tabla y el servicio facial). */
  sede: string;
  area: string;
  turno?: string | null;
  /**
   * IDs de catálogo (UUID). `undefined` = no cambiar el valor guardado en
   * PostgreSQL; `null` = "Sin asignar" de forma explícita.
   */
  sedeId?: string | null;
  areaId?: string | null;
  turnoId?: string | null;
  status: EmployeeStatus;
  /** Obligatorio al registrar un alta INACTIVA o al pasar de ACTIVO a INACTIVO. */
  motivoBaja?: string;
  referencePhotoUrl?: string;
}

interface CatalogOption {
  id: string;
  label: string;
}

const KEEP_VALUE = '__sin_cambios__';

interface CatalogSelectProps {
  id: string;
  label: string;
  options: CatalogOption[];
  valueId: string | null | undefined;
  currentName: string;
  loading: boolean;
  className: string;
  hint?: string;
  onChange: (id: string | null | undefined, name: string) => void;
}

function CatalogSelect({
  id,
  label,
  options,
  valueId,
  currentName,
  loading,
  className,
  hint,
  onChange,
}: CatalogSelectProps) {
  const selectValue =
    valueId === undefined ? KEEP_VALUE : valueId === null ? '' : valueId;
  // Un valor guardado que ya no está activo en el catálogo se conserva visible
  // para no borrarlo sin que el usuario lo decida.
  const missingCurrent =
    typeof valueId === 'string' && !options.some((option) => option.id === valueId);

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500"
      >
        {label}
      </label>
      <select
        id={id}
        value={selectValue}
        disabled={loading}
        onChange={(event) => {
          const next = event.currentTarget.value;
          if (next === KEEP_VALUE) onChange(undefined, currentName);
          else if (next === '') onChange(null, '');
          else onChange(next, options.find((option) => option.id === next)?.label ?? '');
        }}
        className={className}
      >
        {loading && <option value={selectValue}>Cargando catálogo...</option>}
        {!loading && valueId === undefined && (
          <option value={KEEP_VALUE}>
            {currentName ? `${currentName} (sin cambios)` : 'Sin cambios'}
          </option>
        )}
        {!loading && <option value="">Sin asignar</option>}
        {!loading && missingCurrent && (
          <option value={valueId}>
            {currentName || 'Valor actual'} (inactivo o no disponible)
          </option>
        )}
        {!loading &&
          options.map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
      </select>
      {hint && <p className="mt-1.5 text-xs font-semibold text-slate-500">{hint}</p>}
    </div>
  );
}

function turnoLabel(turno: TurnoCatalogo): string {
  if (!turno.horaEntrada || !turno.horaSalida) return turno.nombre;
  const tolerancia =
    turno.toleranciaMinutos ? ` · tolerancia ${turno.toleranciaMinutos} min` : '';
  return `${turno.nombre} (${turno.horaEntrada}–${turno.horaSalida}${tolerancia})`;
}

function toOptions(items: Catalogo[]): CatalogOption[] {
  return items.map((item) => ({ id: item.id, label: item.nombre }));
}

/** Resuelve un ID desconocido (`undefined`) por nombre cuando el catálogo ya cargó. */
function resolveIdByName(
  id: string | null | undefined,
  name: string | null | undefined,
  options: CatalogOption[],
): string | null | undefined {
  if (id !== undefined || !name) return id;
  const match = options.find(
    (option) => option.label.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  return match ? match.id : undefined;
}

interface EmployeeFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialDraft?: EmployeeDraft | null;
  existingEmployees: Employee[];
  onClose: () => void;
  onSave: (draft: EmployeeDraft, photo?: File) => Promise<string | null>;
  /**
   * Guarda el empleado en PostgreSQL y abre el Kiosco en modo registro facial.
   * Devuelve un mensaje de error, o null si ya se está navegando al Kiosco.
   */
  onEnrollInKiosk: (draft: EmployeeDraft, photo?: File) => Promise<string | null>;
}

const EMPTY_DRAFT: EmployeeDraft = {
  employeeNumber: '',
  fullName: '',
  sede: '',
  area: '',
  turno: null,
  sedeId: null,
  areaId: null,
  turnoId: null,
  status: 'ACTIVO',
};

interface CatalogState {
  loading: boolean;
  error: string | null;
  sedes: CatalogOption[];
  areas: CatalogOption[];
  turnos: CatalogOption[];
}

export function EmployeeFormModal({
  open,
  mode,
  initialDraft,
  existingEmployees,
  onClose,
  onSave,
  onEnrollInKiosk,
}: EmployeeFormModalProps) {
  const [draft, setDraft] = useState<EmployeeDraft>(
    () => initialDraft ?? EMPTY_DRAFT,
  );
  // Foto opcional adjunta como archivo. La webcam NO se enciende en el modal:
  // el rostro base se captura en el Kiosco (evita dejar la cámara bloqueada).
  const [photoForRegistration, setPhotoForRegistration] = useState<File | null>(null);
  const [uploadedPhotoPreview, setUploadedPhotoPreview] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState<'save' | 'kiosk' | null>(null);

  const [catalogs, setCatalogs] = useState<CatalogState>({
    loading: true,
    error: null,
    sedes: [],
    areas: [],
    turnos: [],
  });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCatalogs((current) => ({ ...current, loading: true, error: null }));
    Promise.all([apiGetSedes(), apiGetAreas(), apiGetTurnos()])
      .then(([sedes, areas, turnos]) => {
        if (cancelled) return;
        const next: CatalogState = {
          loading: false,
          error: null,
          sedes: toOptions(sedes),
          areas: toOptions(areas),
          turnos: turnos.map((turno) => ({ id: turno.id, label: turnoLabel(turno) })),
        };
        setCatalogs(next);
        setDraft((current) => ({
          ...current,
          sedeId: resolveIdByName(current.sedeId, current.sede, next.sedes),
          areaId: resolveIdByName(current.areaId, current.area, next.areas),
          turnoId: resolveIdByName(
            current.turnoId,
            current.turno,
            toOptions(turnos),
          ),
        }));
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setCatalogs({
          loading: false,
          error:
            error instanceof Error
              ? `${error.message} Los valores actuales del empleado se conservarán.`
              : 'No se pudieron cargar los catálogos. Los valores actuales se conservarán.',
          sedes: [],
          areas: [],
          turnos: [],
        });
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!photoForRegistration) {
      setUploadedPhotoPreview(null);
      return;
    }
    const previewUrl = URL.createObjectURL(photoForRegistration);
    setUploadedPhotoPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [photoForRegistration]);

  if (!open) return null;

  const numberExists = existingEmployees.some(
    (e) =>
      e.employeeNumber === draft.employeeNumber.trim() &&
      mode === 'create',
  );

  // Mismas reglas que Express y el servicio facial (evita un 422 al registrar la foto).
  const numberError = validateEmployeeNumber(draft.employeeNumber);
  const nameError = validateFullName(draft.fullName);
  // Baja lógica: Express exige motivo cuando el empleado pasa a INACTIVO.
  const needsReason =
    draft.status === 'INACTIVO' && (mode === 'create' || initialDraft?.status !== 'INACTIVO');
  const reasonError = needsReason ? validateReason(draft.motivoBaja) : null;

  /** Borrador validado listo para Express, o null (y muestra el error). */
  const validDraft = (): EmployeeDraft | null => {
    if (numberError || nameError || reasonError) {
      setSaveError(numberError ?? nameError ?? `Motivo de baja: ${reasonError}`);
      return null;
    }
    return {
      ...draft,
      employeeNumber: draft.employeeNumber.trim(),
      fullName: draft.fullName.trim(),
      sede: draft.sede.trim(),
      area: draft.area.trim(),
      motivoBaja: needsReason ? normalizeReason(draft.motivoBaja) : undefined,
    };
  };

  const run = async (action: 'save' | 'kiosk') => {
    if (saving) return;
    const payload = validDraft();
    if (!payload) return;
    setSaveError(null);
    setSaving(action);
    try {
      const photo = photoForRegistration ?? undefined;
      const error =
        action === 'save' ? await onSave(payload, photo) : await onEnrollInKiosk(payload, photo);
      if (error) {
        setSaveError(error);
        setSaving(null);
      } else if (action === 'save') {
        setSaving(null);
        onClose();
      }
      // action === 'kiosk' sin error: el navegador ya está abriendo el Kiosco
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'No se pudo guardar el empleado.');
      setSaving(null);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void run('save');
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 bg-cargo-card px-4 py-3.5 text-base text-slate-900 outline-none transition focus:border-cargo-navy focus:ring-2 focus:ring-cargo-navy/20';

  return createPortal(
    <div
      className="employee-form-modal-overlay"
      onClick={onClose}
    >
      <div
        className="employee-form-modal-card animate-scale-in"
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-5">
          <div>
            <label className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500">
              Número de empleado *
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={draft.employeeNumber}
              onChange={(event) => {
                const employeeNumber = event.currentTarget.value.replace(/\D/g, '');
                setDraft((current) => ({ ...current, employeeNumber }));
              }}
              placeholder="Ej. 12345"
              maxLength={50}
              className={`${inputClass} font-mono tracking-widest ${mode === 'edit' ? 'bg-slate-100' : ''}`}
              readOnly={mode === 'edit'}
            />
            {numberExists && (
              <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                El número ya existe: al guardar se actualizarán Nombre, Sede, Área
                y Turno conservando su historial de asistencias.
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
              onChange={(event) => {
                const fullName = event.currentTarget.value;
                setDraft((current) => ({ ...current, fullName }));
              }}
              placeholder="Nombre y apellidos"
              className={inputClass}
              maxLength={200}
              aria-invalid={!!draft.fullName && !!nameError}
            />
            {draft.fullName.trim() && nameError && (
              <p className="mt-2 text-xs font-semibold text-red-700">{nameError}</p>
            )}
          </div>
          {catalogs.error && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-semibold text-amber-700">
              {catalogs.error}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <CatalogSelect
              id="employee-sede"
              label="Sede"
              options={catalogs.sedes}
              valueId={draft.sedeId}
              currentName={draft.sede}
              loading={catalogs.loading}
              className={inputClass}
              onChange={(sedeId, sede) =>
                setDraft((current) => ({ ...current, sedeId, sede }))
              }
            />
            <CatalogSelect
              id="employee-area"
              label="Área"
              options={catalogs.areas}
              valueId={draft.areaId}
              currentName={draft.area}
              loading={catalogs.loading}
              className={inputClass}
              onChange={(areaId, area) =>
                setDraft((current) => ({ ...current, areaId, area }))
              }
            />
          </div>
          <CatalogSelect
            id="employee-turno"
            label="Turno"
            options={catalogs.turnos}
            valueId={draft.turnoId}
            currentName={draft.turno ?? ''}
            loading={catalogs.loading}
            className={inputClass}
            hint={
              draft.turnoId === null
                ? 'Sin turno asignado no se calcula la puntualidad (se registra como "No aplica").'
                : undefined
            }
            onChange={(turnoId, turno) =>
              setDraft((current) => ({ ...current, turnoId, turno: turno || null }))
            }
          />
          <div>
            <label className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500">
              Estado
            </label>
            <div className="flex gap-2">
              {(['ACTIVO', 'INACTIVO'] as EmployeeStatus[]).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() =>
                    setDraft((current) => ({ ...current, status }))
                  }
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
          {needsReason && (
            <div>
              <label
                htmlFor="employee-motivo-baja"
                className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500"
              >
                Motivo de la baja *
              </label>
              <textarea
                id="employee-motivo-baja"
                rows={2}
                maxLength={REASON_MAX + 50}
                value={draft.motivoBaja ?? ''}
                onChange={(event) => {
                  const motivoBaja = event.currentTarget.value;
                  setDraft((current) => ({ ...current, motivoBaja }));
                }}
                placeholder="Ej. Renuncia voluntaria"
                className={inputClass}
              />
              <p className="mt-1.5 text-xs font-semibold text-slate-500">
                Se guarda con la fecha de baja y queda en la bitácora de auditoría (5 a 255 caracteres).
              </p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm font-bold text-slate-700">
                <Camera size={17} className="text-cargo-navy" />
                Fotografía biométrica (rostro base)
              </p>
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Opcional
              </span>
            </div>
            <p className="mt-2 text-xs font-semibold text-slate-500">
              Recomendado: guarde al empleado y capture su rostro en el Kiosco (3 capturas guiadas:
              frente, izquierda y derecha). También puede adjuntar una foto JPEG o guardar sin foto y
              registrarla después.
            </p>

            <button
              type="button"
              onClick={() => void run('kiosk')}
              disabled={!!saving}
              className="btn btn-primary btn-md mt-3 w-full"
            >
              {saving === 'kiosk' ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <ScanFace size={16} />
              )}
              {saving === 'kiosk' ? 'Guardando y abriendo Kiosco…' : 'Registrar rostro en Kiosco'}
            </button>

            {uploadedPhotoPreview && (
              <div className="relative mt-3 h-40 overflow-hidden rounded-lg bg-[#0D1428] sm:h-48">
                <img
                  src={uploadedPhotoPreview}
                  alt="Fotografía adjunta del empleado"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              </div>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
              <label className="btn btn-outline btn-sm flex-1 cursor-pointer">
                <Paperclip size={14} />
                {photoForRegistration ? 'Cambiar foto adjunta' : 'Adjuntar foto'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (!file) return;
                    setPhotoForRegistration(file);
                    setSaveError(null);
                    event.currentTarget.value = '';
                  }}
                />
              </label>
              {photoForRegistration && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotoForRegistration(null);
                    setSaveError(null);
                  }}
                  className="btn btn-ghost btn-sm"
                >
                  <RotateCcw size={14} />
                  Quitar
                </button>
              )}
            </div>
            {photoForRegistration && (
              <p className="mt-2 text-xs font-semibold text-slate-500">
                La foto adjunta se enviará al servicio facial al guardar (exige exactamente un rostro).
              </p>
            )}
          </div>

          {saveError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700">
              {saveError}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-lg border border-slate-300 px-4 py-3.5 text-base font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!!saving}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-cargo-navy px-4 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-cargo-navy-hover active:scale-[0.98]"
            >
              <Save size={18} />
              {saving === 'save' ? 'Guardando...' : mode === 'create' ? 'Registrar empleado' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
