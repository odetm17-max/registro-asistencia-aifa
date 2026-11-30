import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Loader2, X } from 'lucide-react';
import {
  REASON_MAX,
  normalizeReason,
  validateReason,
} from '../../utils/reasonValidation';

interface ReasonPromptModalProps {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Campos adicionales (p. ej. el nuevo tipo de evento). */
  children?: ReactNode;
  /** Deshabilita confirmar mientras los campos adicionales no sean válidos. */
  extraValid?: boolean;
  onCancel: () => void;
  /** Devuelve un mensaje de error (se muestra tal cual) o null si tuvo éxito. */
  onConfirm: (reason: string) => Promise<string | null>;
}

/**
 * Pide el motivo obligatorio de una acción auditada y muestra el error real
 * que devuelva Express (p. ej. "dejaría secuencia inválida").
 */
export function ReasonPromptModal({
  title,
  description,
  confirmLabel,
  danger = false,
  children,
  extraValid = true,
  onCancel,
  onConfirm,
}: ReasonPromptModalProps) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onCancel, submitting]);

  const reasonError = validateReason(reason);
  const length = normalizeReason(reason).length;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTouched(true);
    if (reasonError || !extraValid || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const result = await onConfirm(normalizeReason(reason));
      if (result) setError(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={() => !submitting && onCancel()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reason-modal-title"
        className="animate-scale-in w-full max-w-md rounded-2xl bg-cargo-card p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <h3
            id="reason-modal-title"
            className="flex items-center gap-2 font-display text-lg font-bold text-slate-900"
          >
            {danger && <AlertTriangle size={18} className="text-cargo-red" />}
            {title}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </div>
        <div className="mt-2 text-sm text-slate-600">{description}</div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {children}
          <div>
            <label
              htmlFor="reason-modal-text"
              className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500"
            >
              Motivo (obligatorio)
            </label>
            <textarea
              id="reason-modal-text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              onBlur={() => setTouched(true)}
              rows={3}
              maxLength={REASON_MAX + 50}
              autoFocus
              placeholder="Ej. Marcaje duplicado por doble toque en el kiosco"
              className="w-full rounded-lg border border-slate-300 bg-cargo-card px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-cargo-navy focus:ring-2 focus:ring-cargo-navy/20"
              aria-invalid={touched && !!reasonError}
            />
            <div className="mt-1 flex justify-between text-xs font-semibold">
              <span className="text-red-700">{touched && reasonError ? reasonError : ''}</span>
              <span className={length > REASON_MAX ? 'text-red-700' : 'text-slate-400'}>
                {length}/{REASON_MAX}
              </span>
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm font-semibold text-red-700">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-3 sm:flex-row">
            <button
              type="button"
              onClick={onCancel}
              disabled={submitting}
              className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting || !!reasonError || !extraValid}
              className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold text-white shadow-sm transition disabled:cursor-not-allowed disabled:opacity-50 ${
                danger ? 'bg-cargo-red hover:opacity-90' : 'bg-cargo-navy hover:bg-cargo-navy-hover'
              }`}
            >
              {submitting && <Loader2 size={15} className="animate-spin" />}
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
