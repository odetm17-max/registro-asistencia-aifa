import { useState } from 'react';
import type { FormEvent } from 'react';
import { CheckCircle2, KeyRound, Mail, X } from 'lucide-react';
import { requestPasswordRecovery } from '../../services/mockStorageService';

interface PasswordRecoveryModalProps {
  onClose: () => void;
}

export function PasswordRecoveryModal({ onClose }: PasswordRecoveryModalProps) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = requestPasswordRecovery(email);
    if (!result) {
      setError(true);
      return;
    }
    setError(false);
    setTempPassword(result.tempPassword);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-scale-in w-full max-w-md rounded-2xl border border-slate-200 bg-cargo-card p-8 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2 className="font-display text-xl font-extrabold text-[#1D2659] md:text-2xl">
              ¿Olvidaste tu contraseña?
            </h2>
            <p className="mt-1.5 text-sm font-medium text-slate-600 md:text-base">
              Ingresa el correo del administrador para generar una clave
              temporal.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X size={20} />
          </button>
        </div>

        {tempPassword === null ? (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="mb-2 block text-base font-bold text-slate-800">
                Correo del administrador
              </label>
              <div className="relative">
                <Mail
                  size={22}
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(false);
                  }}
                  placeholder="admin@carga-aerea.com"
                  className="h-14 w-full rounded-xl border-2 border-slate-300 bg-white pl-12 pr-4 text-lg font-semibold text-slate-900 outline-none transition placeholder:font-normal placeholder:text-slate-400 focus:border-[#1D2659] focus:ring-2 focus:ring-cargo-navy/20"
                />
              </div>
            </div>

            {error && (
              <p className="animate-fade-in rounded-xl bg-cargo-red-soft px-4 py-3 text-sm font-bold text-[#BD2537]">
                No se encontró una cuenta de administrador con ese correo.
              </p>
            )}

            <button
              type="submit"
              className="flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-[#1D2659] px-8 text-lg font-bold text-white shadow-lg transition hover:bg-[#141A40] active:scale-[0.98]"
            >
              <KeyRound size={22} />
              Generar clave temporal
            </button>
          </form>
        ) : (
          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <CheckCircle2 size={26} className="mt-0.5 shrink-0 text-[#10B981]" />
              <div>
                <p className="text-base font-bold text-emerald-700">
                  Clave temporal asignada correctamente
                </p>
                <p className="mt-1 text-sm font-medium text-slate-600">
                  Se ha restablecido su acceso. Utilice la siguiente contraseña
                  para iniciar sesión; el sistema le pedirá cambiarla
                  obligatoriamente.
                </p>
              </div>
            </div>

            <div className="rounded-xl border-2 border-dashed border-[#1D2659]/30 bg-white px-4 py-4 text-center">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Contraseña temporal
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tracking-wider text-[#1D2659]">
                {tempPassword}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-[#1D2659] px-8 text-lg font-bold text-white shadow-lg transition hover:bg-[#141A40] active:scale-[0.98]"
            >
              Ir a iniciar sesión
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
