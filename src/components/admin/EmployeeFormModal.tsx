import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  RotateCcw,
  Save,
  UserPlus,
  X,
} from 'lucide-react';
import type { Employee, EmployeeStatus } from '../../types';
import { generateDemoPhoto } from '../../utils/exportUtils';

export interface EmployeeDraft {
  employeeNumber: string;
  fullName: string;
  sede: string;
  area: string;
  status: EmployeeStatus;
  referencePhotoUrl?: string;
}

interface EmployeeFormModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  initialDraft?: EmployeeDraft | null;
  existingEmployees: Employee[];
  onClose: () => void;
  onSave: (draft: EmployeeDraft, photo?: string | File) => Promise<string | null>;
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
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photoForRegistration, setPhotoForRegistration] = useState<string | File | null>(null);
  const [uploadedPhotoPreview, setUploadedPhotoPreview] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    if (open) {
      setDraft(initialDraft ?? EMPTY_DRAFT);
      setCameraError(null);
      setPhotoForRegistration(null);
      setUploadedPhotoPreview(null);
      setSaveError(null);
      setSaving(false);
    }
  }, [open, initialDraft]);

  useEffect(() => {
    if (!photoForRegistration || typeof photoForRegistration === 'string') {
      setUploadedPhotoPreview(null);
      return;
    }
    const previewUrl = URL.createObjectURL(photoForRegistration);
    setUploadedPhotoPreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [photoForRegistration]);

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }

    let cancelled = false;
    const startStream = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch {
        setCameraError('Sin cámara disponible. Puede usar la captura simulada.');
      }
    };

    void startStream();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, stopStream]);

  if (!open) return null;

  const numberExists = existingEmployees.some(
    (e) =>
      e.employeeNumber === draft.employeeNumber.trim() &&
      mode === 'create',
  );

  const captureSimulated = () => {
    const simulatedPhoto = generateDemoPhoto(
      draft.fullName.trim() || 'Foto base',
      'Captura simulada · lista para el registro biométrico',
    );
    setDraft({
      ...draft,
      referencePhotoUrl: simulatedPhoto,
    });
    setPhotoForRegistration(simulatedPhoto);
  };

  const captureReference = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) {
      captureSimulated();
      return;
    }

    const targetWidth = 400;
    const targetHeight = 300;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    const cropWidth = Math.min(sourceWidth, (sourceHeight * 4) / 3);
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.translate(targetWidth, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      video,
      (sourceWidth - cropWidth) / 2,
      0,
      cropWidth,
      sourceHeight,
      0,
      0,
      targetWidth,
      targetHeight,
    );
    ctx.restore();
    const capturedPhoto = canvas.toDataURL('image/jpeg', 0.85);
    setDraft({ ...draft, referencePhotoUrl: capturedPhoto });
    setPhotoForRegistration(capturedPhoto);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.employeeNumber.trim() || !draft.fullName.trim() || saving) return;
    setSaveError(null);
    setSaving(true);
    try {
      const error = await onSave({
        ...draft,
        employeeNumber: draft.employeeNumber.trim(),
        fullName: draft.fullName.trim(),
        sede: draft.sede.trim() || 'Sede Central',
        area: draft.area.trim() || 'Sin área',
      }, photoForRegistration ?? undefined);
      if (error) setSaveError(error);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'No se pudo guardar el empleado.');
    } finally {
      setSaving(false);
    }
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

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="flex items-center gap-2 text-sm font-bold text-slate-700">
                <Camera size={17} className="text-cargo-navy" />
                Capturar fotografía base del empleado
              </p>
              <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Opcional
              </span>
            </div>
            <div className="relative mt-3 h-36 overflow-hidden rounded-lg bg-[#0D1428]">
              <video
                ref={videoRef}
                muted
                playsInline
                className="absolute inset-0 h-full w-full object-cover"
                style={{ transform: 'scaleX(-1)' }}
              />
              <canvas ref={canvasRef} className="hidden" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-24 w-20 rounded-[50%] border-2 border-dashed border-white/60" />
              </div>
              {(uploadedPhotoPreview || draft.referencePhotoUrl) && (
                <img
                  src={uploadedPhotoPreview || draft.referencePhotoUrl}
                  alt="Fotografía base del empleado"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
              {cameraError && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60 px-4 text-center text-xs font-semibold text-white">
                  {cameraError}
                </div>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <label className="btn btn-outline btn-sm flex-1 cursor-pointer">
                Adjuntar foto
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    if (!file) return;
                    setPhotoForRegistration(file);
                    setDraft({ ...draft, referencePhotoUrl: undefined });
                    setSaveError(null);
                    event.currentTarget.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={captureReference}
                className="btn btn-outline btn-sm flex-1"
              >
                <Camera size={14} />
                Capturar foto
              </button>
              <button
                type="button"
                onClick={captureSimulated}
                className="btn btn-ghost btn-sm"
              >
                Captura simulada
              </button>
              {(photoForRegistration || draft.referencePhotoUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    setPhotoForRegistration(null);
                    setDraft({ ...draft, referencePhotoUrl: undefined });
                    setSaveError(null);
                  }}
                  className="btn btn-ghost btn-sm"
                >
                  <RotateCcw size={14} />
                  Quitar
                </button>
              )}
            </div>
            <p className="mt-2 text-xs font-semibold text-slate-500">
              Al guardar, la foto se enviará al servicio facial, que exige
              exactamente un rostro. La captura simulada no es válida para ese registro.
            </p>
          </div>

          {saveError && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700">
              {saveError}
            </p>
          )}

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
              disabled={saving}
              className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-cargo-navy px-4 py-3.5 text-base font-bold text-white shadow-sm transition hover:bg-cargo-navy-hover active:scale-[0.98]"
            >
              <Save size={18} />
              {saving ? 'Guardando...' : mode === 'create' ? 'Registrar empleado' : 'Guardar cambios'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
