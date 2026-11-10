import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, Lock, LogIn, Mail } from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import type { AdminUser } from '../../types';
import { authenticateAdmin } from '../../services/mockStorageService';
import { PasswordRecoveryModal } from './PasswordRecoveryModal';
import { ForcePasswordChangeModal } from './ForcePasswordChangeModal';

interface AdminLoginPageProps {
  onSuccess: (remember: boolean) => void;
  onCancel: () => void;
}

export function AdminLoginPage({ onSuccess, onCancel }: AdminLoginPageProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [pendingUser, setPendingUser] = useState<AdminUser | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const user = authenticateAdmin(identifier, password);
    if (!user) {
      setError(true);
      return;
    }
    if (user.mustChangePassword) {
      setPendingUser(user);
      return;
    }
    onSuccess(remember);
  };

  const inputClass =
    'h-12 w-full rounded-xl border border-slate-200 bg-slate-50 pl-11 pr-4 text-sm font-semibold text-slate-900 outline-none transition placeholder:font-normal placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#1C2A52] focus:bg-white focus:ring-2 focus:ring-[#1C2A52]/15';

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-4">
      <div className="w-full max-w-md">
        <div className="animate-scale-in w-full max-w-md rounded-2xl border border-slate-100 bg-white p-8 shadow-xl">
          <BrandLogo className="h-12" wrapperClassName="mx-auto mb-4" />
          <span className="mb-1 block text-center text-xs font-semibold uppercase tracking-wider text-[#C82333]">
            Acceso Administrativo
          </span>
          <h1 className="text-center text-2xl font-bold text-[#1C2A52]">
            Bienvenido de nuevo
          </h1>
          <p className="mb-6 text-center text-sm text-slate-500">
            Ingresa tus credenciales para administrar la asistencia del personal
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500"
              >
                Usuario o correo
              </label>
              <div className="relative">
                <Mail
                  size={17}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    setError(false);
                  }}
                  placeholder="Tu usuario o correo"
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500"
              >
                Contraseña
              </label>
              <div className="relative">
                <Lock
                  size={17}
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError(false);
                  }}
                  placeholder="••••••••"
                  className={inputClass}
                />
              </div>
            </div>

            {error && (
              <p className="animate-fade-in rounded-xl bg-[#C82333]/10 px-4 py-3 text-center text-sm font-bold text-[#C82333]">
                Credenciales incorrectas. Verifique usuario y contraseña.
              </p>
            )}

            <div className="flex items-center justify-between gap-3">
              <label className="flex cursor-pointer select-none items-center gap-2 text-sm font-semibold text-slate-500">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="h-4 w-4 cursor-pointer accent-[#1C2A52]"
                />
                Recordarme
              </label>
              <button
                type="button"
                onClick={() => setRecoveryOpen(true)}
                className="text-sm font-semibold text-[#1C2A52] underline-offset-4 transition hover:text-[#C82333] hover:underline"
              >
                ¿Olvidaste tu contraseña?
              </button>
            </div>

            <button
              type="submit"
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-[#1C2A52] py-3 text-center font-semibold text-white transition hover:bg-[#15203e] active:scale-[0.99]"
            >
              <LogIn size={18} />
              Iniciar sesión
            </button>
          </form>
        </div>

        <button
          type="button"
          onClick={onCancel}
          className="mx-auto mt-6 flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-slate-500 transition hover:text-[#1C2A52]"
        >
          <ArrowLeft size={16} />
          Ir al kiosco de asistencia
        </button>
      </div>

      {recoveryOpen && (
        <PasswordRecoveryModal onClose={() => setRecoveryOpen(false)} />
      )}

      {pendingUser && (
        <ForcePasswordChangeModal
          username={pendingUser.username}
          onComplete={() => onSuccess(remember)}
          onLogout={onCancel}
        />
      )}
    </div>
  );
}
