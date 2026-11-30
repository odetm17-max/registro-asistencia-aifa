import { useState } from 'react';
import type { FormEvent } from 'react';
import { KeyRound, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { updateAdminPassword } from '../../services/mockStorageService';
import { validatePasswordSecurity } from '../../utils/passwordSecurity';
import { PasswordChecklist } from './PasswordChecklist';
import { PasswordToggleButton } from './PasswordToggleButton';

interface ForcePasswordChangeModalProps {
  username: string;
  /** Contraseña temporal ya conocida (recién usada en el login). Si falta, se pide. */
  currentPassword?: string;
  onComplete: () => void;
  onLogout: () => void;
}

export function ForcePasswordChangeModal({
  username,
  currentPassword: knownCurrentPassword,
  onComplete,
  onLogout,
}: ForcePasswordChangeModalProps) {
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Las contraseñas siempre inician ocultas
  const [showTemporaryPassword, setShowTemporaryPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const currentPassword = knownCurrentPassword ?? temporaryPassword;
  const validation = validatePasswordSecurity(newPassword);
  const matches = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit =
    validation.isValid && matches && currentPassword.length > 0 && !saving;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    if (newPassword === currentPassword) {
      setError('La nueva contraseña debe ser diferente a la temporal.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      // Express valida la temporal, aplica la política y libera el bloqueo
      await updateAdminPassword(newPassword, currentPassword);
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'h-14 w-full rounded-xl border-2 border-slate-300 bg-white pl-12 pr-4 text-lg font-semibold text-slate-900 outline-none transition placeholder:font-normal placeholder:text-slate-400 focus:border-[#1D2659] focus:ring-2 focus:ring-cargo-navy/20';

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm">
      <div className="animate-scale-in w-full max-w-md rounded-2xl border border-slate-200 bg-cargo-card p-8 shadow-xl md:p-10">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-cargo-red-soft">
            <ShieldAlert size={28} className="text-[#BD2537]" />
          </div>
          <div>
            <h2 className="font-display text-xl font-extrabold text-[#1D2659] md:text-2xl">
              Actualización de Contraseña Obligatoria
            </h2>
            <p className="mt-1 text-sm font-medium text-slate-600 md:text-base">
              Ha ingresado con una contraseña temporal. Configure una nueva
              contraseña para continuar.
            </p>
          </div>
        </div>

        <div className="mt-6 rounded-xl bg-slate-100 px-4 py-2.5 text-center">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Sesión de
          </p>
          <p className="font-mono text-base font-bold text-[#1D2659]">{username}</p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {knownCurrentPassword === undefined && (
            <div>
              <label className="mb-2 block text-base font-bold text-slate-800">
                Contraseña temporal
              </label>
              <div className="relative">
                <Lock
                  size={22}
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  type={showTemporaryPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={temporaryPassword}
                  onChange={(e) => setTemporaryPassword(e.target.value)}
                  placeholder="La que le entregó el SUPERADMIN"
                  className={`${inputClass} !pr-14`}
                />
                <PasswordToggleButton
                  visible={showTemporaryPassword}
                  onToggle={() => setShowTemporaryPassword((v) => !v)}
                  className="absolute right-2 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[#1D2659] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1D2659]"
                  size={20}
                />
              </div>
            </div>
          )}
          <div>
            <label className="mb-2 block text-base font-bold text-slate-800">
              Nueva Contraseña
            </label>
            <div className="relative">
              <KeyRound
                size={22}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className={`${inputClass} !pr-14`}
              />
                <PasswordToggleButton
                  visible={showNewPassword}
                  onToggle={() => setShowNewPassword((v) => !v)}
                  className="absolute right-2 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[#1D2659] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1D2659]"
                  size={20}
                />
            </div>
          </div>

          <div>
            <label className="mb-2 block text-base font-bold text-slate-800">
              Confirmar Nueva Contraseña
            </label>
            <div className="relative">
              <KeyRound
                size={22}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className={`${inputClass} !pr-14`}
              />
                <PasswordToggleButton
                  visible={showConfirmPassword}
                  onToggle={() => setShowConfirmPassword((v) => !v)}
                  className="absolute right-2 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[#1D2659] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1D2659]"
                  size={20}
                />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white/60 p-4">
            <p className="mb-3 text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Parámetros de seguridad
            </p>
            <PasswordChecklist checks={validation.checks} />
            <p
              className={`mt-3 flex items-center gap-2 border-t border-slate-100 pt-3 text-sm font-bold ${
                matches ? 'text-[#10B981]' : 'text-[#BD2537]'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] text-white ${
                  matches ? 'bg-[#10B981]' : 'bg-[#BD2537]'
                }`}
              >
                {matches ? '✓' : '✗'}
              </span>
              Las contraseñas coinciden
            </p>
          </div>

          {error && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-[#1D2659] px-8 text-lg font-bold text-white shadow-lg transition hover:bg-[#141A40] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving ? 'Guardando…' : 'Establecer contraseña y acceder'}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-slate-500 transition hover:text-[#BD2537]"
          >
            <LogOut size={16} />
            Cerrar sesión y salir
          </button>
        </form>
      </div>
    </div>
  );
}
