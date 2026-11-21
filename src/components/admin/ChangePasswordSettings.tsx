import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  getAdminUser,
  updateAdminPassword,
  verifyAdminPassword,
} from '../../services/mockStorageService';
import { validatePasswordSecurity } from '../../utils/passwordSecurity';
import { PasswordChecklist } from './PasswordChecklist';
import { formatDateEs } from '../../utils/exportUtils';

export function ChangePasswordSettings() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [version, setVersion] = useState(0);

  const adminUser = useMemo(
    () => getAdminUser(),
    [version],
  );

  const validation = validatePasswordSecurity(newPassword);
  const matches = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit =
    validation.isValid && matches && currentPassword.length > 0;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    if (!verifyAdminPassword(currentPassword)) {
      setError('La contraseña actual es incorrecta. Verifique sus credenciales.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('La nueva contraseña debe ser diferente a la actual.');
      return;
    }
    await updateAdminPassword(newPassword, currentPassword);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setSuccess(true);
    setVersion((v) => v + 1);
  };

  const inputClass =
    'h-14 w-full rounded-xl border-2 border-slate-300 bg-white pl-12 pr-4 text-lg font-semibold text-slate-900 outline-none transition placeholder:font-normal placeholder:text-slate-400 focus:border-[#1D2659] focus:ring-2 focus:ring-cargo-navy/20';

  return (
    <div className="space-y-6">
      {success && (
        <div className="animate-fade-in flex items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 shadow-card">
          <CheckCircle2 size={26} className="shrink-0 text-[#10B981]" />
          <p className="text-base font-bold text-emerald-700">
            Contraseña actualizada correctamente. Su nueva contraseña quedó
            activa para los próximos inicios de sesión.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="rounded-2xl bg-cargo-card p-6 shadow-card xl:col-span-1">
          <h3 className="font-display text-lg font-bold text-[#1D2659]">
            Configuración de Cuenta
          </h3>
          <div className="mt-5 space-y-3.5">
            <div className="flex items-center gap-3 rounded-xl bg-white px-4 py-3.5">
              <User size={22} className="shrink-0 text-[#1D2659]" />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Usuario
                </p>
                <p className="truncate font-mono text-base font-bold text-slate-900">
                  {adminUser.username}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white px-4 py-3.5">
              <Mail size={22} className="shrink-0 text-[#1D2659]" />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Correo
                </p>
                <p className="truncate text-sm font-semibold text-slate-900">
                  {adminUser.email}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-white px-4 py-3.5">
              <ShieldCheck
                size={22}
                className={
                  adminUser.mustChangePassword ? 'text-[#BD2537]' : 'text-[#10B981]'
                }
              />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Estado de seguridad
                </p>
                <p
                  className={`text-sm font-bold ${
                    adminUser.mustChangePassword
                      ? 'text-[#BD2537]'
                      : 'text-emerald-700'
                  }`}
                >
                  {adminUser.mustChangePassword
                    ? 'Cambio de contraseña pendiente'
                    : 'Contraseña configurada'}
                </p>
              </div>
            </div>
            <p className="px-1 text-xs font-medium text-slate-400">
              Última actualización:{' '}
              {formatDateEs(adminUser.updatedAt.slice(0, 10))}
            </p>
          </div>
        </div>

        <div className="rounded-2xl bg-cargo-card p-6 shadow-card xl:col-span-2 md:p-8">
          <h3 className="font-display text-lg font-bold text-[#1D2659]">
            Cambio de Contraseña
          </h3>
          <p className="mt-1 text-sm font-medium text-slate-600">
            Configure una nueva contraseña para el acceso al panel de
            administración.
          </p>

          <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <div>
                <label className="mb-2 block text-base font-bold text-slate-800">
                  Contraseña Actual
                </label>
                <div className="relative">
                  <Lock
                    size={22}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      setError(null);
                      setSuccess(false);
                    }}
                    placeholder="••••••••"
                    className={inputClass}
                  />
                </div>
              </div>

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
                    type="password"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setError(null);
                      setSuccess(false);
                    }}
                    placeholder="••••••••"
                    className={inputClass}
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
                    type="password"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError(null);
                      setSuccess(false);
                    }}
                    placeholder="••••••••"
                    className={inputClass}
                  />
                </div>
              </div>

              {error && (
                <p className="animate-fade-in rounded-xl bg-cargo-red-soft px-4 py-3 text-sm font-bold text-[#BD2537]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={!canSubmit}
                className="flex h-14 w-full items-center justify-center gap-3 rounded-xl bg-[#1D2659] px-8 text-lg font-bold text-white shadow-lg transition hover:bg-[#141A40] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ShieldCheck size={22} />
                Guardar nueva contraseña
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white/60 p-5">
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
          </form>
        </div>
      </div>
    </div>
  );
}
