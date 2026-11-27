import { useEffect } from 'react';
import { CalendarDays, Clock, Hash, User, X } from 'lucide-react';
import type { AttendanceRecord } from '../../types';
import { formatDateEs } from '../../utils/exportUtils';
import { AttendanceEvidenceImage } from './AttendanceEvidenceImage';

interface PhotoLightboxModalProps {
  record: AttendanceRecord | null;
  onClose: () => void;
}

export function PhotoLightboxModal({ record, onClose }: PhotoLightboxModalProps) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  if (!record) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-scale-in w-full max-w-lg rounded-2xl bg-cargo-card p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-cargo-red">
              Evidencia fotográfica · Auditoría
            </p>
            <h3 className="mt-1 font-display text-lg font-bold text-slate-900">
              {record.employeeName}
            </h3>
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

        <div className="mt-4 overflow-hidden rounded-lg border-2 border-cargo-navy bg-slate-900">
          <AttendanceEvidenceImage
            record={record}
            alt={`Fotografía de ${record.employeeName} al registrar ${record.eventType}`}
            className="block h-[300px] w-full bg-slate-900 object-contain"
          />
          <div className="flex items-center justify-between bg-slate-900 px-3 py-2 font-mono text-[10px] text-white/80">
            <span>{record.id}</span>
            <span>
              {record.date} {record.time}
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
              <CalendarDays size={11} /> Fecha servidor
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-slate-900">
              {formatDateEs(record.date)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
              <Clock size={11} /> Hora servidor
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-slate-900">
              {record.time}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
              <Hash size={11} /> ID asistencia
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-slate-900">
              {record.id}
            </p>
          </div>
          <div className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2.5">
            <p className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
              <User size={11} /> Evento
            </p>
            <p className="mt-1 text-xs font-bold text-cargo-navy">{record.eventType}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
