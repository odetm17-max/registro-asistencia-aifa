import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  ArrowLeft,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { BrandLogo } from '../BrandLogo';
import type { AdminUser } from '../../types';
import {
  authenticateAdmin,
  registerAdminUser,
} from '../../services/mockStorageService';
import { PasswordRecoveryModal } from './PasswordRecoveryModal';
import { ForcePasswordChangeModal } from './ForcePasswordChangeModal';
import { PasswordChecklist } from './PasswordChecklist';
import { validatePasswordSecurity } from '../../utils/passwordSecurity';

interface AdminLoginPageProps {
  onSuccess: (remember: boolean) => void;
  onCancel: () => void;
  onGoToKiosk: () => void;
}

interface RegistrationForm {
  username: string;
  email: string;
  password: string;
  authorizationCode: string;
}

const EMPTY_REGISTRATION: RegistrationForm = {
  username: '',
  email: '',
  password: '',
  authorizationCode: '',
};

export function AdminLoginPage({
  onSuccess,
  onCancel,
  onGoToKiosk,
}: AdminLoginPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [pendingUser, setPendingUser] = useState<AdminUser | null>(null);
  const [registration, setRegistration] = useState<RegistrationForm>(
    EMPTY_REGISTRATION,
  );
  const [registrationError, setRegistrationError] = useState('');
  const [registrationSuccess, setRegistrationSuccess] = useState('');

  const passwordValidation = validatePasswordSecurity(registration.password);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const user = await authenticateAdmin(identifier, password, remember);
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

  const handleRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRegistrationError('');
    setRegistrationSuccess('');
    if (!passwordValidation.isValid) {
      setRegistrationError('La contraseña no cumple con las reglas de seguridad.');
      return;
    }
    const result = await registerAdminUser(registration);
    if (!result.ok) {
      setRegistrationError(result.error);
      return;
    }
    setIdentifier(result.user.email);
    setPassword('');
    setRegistration(EMPTY_REGISTRATION);
    setRegistrationSuccess(
      'Administrador registrado correctamente. Inicie sesión con sus nuevas credenciales.',
    );
    setMode('login');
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
            {mode === 'login' ? 'Bienvenido de nuevo' : 'Registrar administrador'}
          </h1>
          <p className="mb-6 text-center text-sm text-slate-500">
            {mode === 'login'
              ? 'Ingresa tus credenciales para administrar la asistencia del personal'
              : 'El alta requiere un código institucional de autorización'}
          </p>

          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setRegistrationError('');
                setRegistrationSuccess('');
              }}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-bold transition ${
                mode === 'login'
                  ? 'bg-white text-[#1C2A52] shadow-sm'
                  : 'text-slate-500 hover:text-[#1C2A52]'
              }`}
            >
              <LogIn size={15} />
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(false);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-bold transition ${
                mode === 'register'
                  ? 'bg-white text-[#1C2A52] shadow-sm'
                  : 'text-slate-500 hover:text-[#1C2A52]'
              }`}
            >
              <UserPlus size={15} />
              Registrar
            </button>
          </div>

          {mode === 'login' ? (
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

              {registrationSuccess && (
                <p className="animate-fade-in rounded-xl bg-emerald-50 px-4 py-3 text-center text-sm font-bold text-emerald-700">
                  {registrationSuccess}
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
          ) : (
            <form onSubmit={handleRegistration} className="space-y-4">
              <div>
                <label
                  htmlFor="register-username"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500"
                >
                  Nombre de usuario
                </label>
                <div className="relative">
                  <UserPlus
                    size={17}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    id="register-username"
                    type="text"
                    autoComplete="username"
                    value={registration.username}
                    onChange={(e) => {
                      setRegistration({ ...registration, username: e.target.value });
                      setRegistrationError('');
                    }}
                    placeholder="Nombre de usuario"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="register-email"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500"
                >
                  Correo electrónico
                </label>
                <div className="relative">
                  <Mail
                    size={17}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    id="register-email"
                    type="email"
                    autoComplete="email"
                    value={registration.email}
                    onChange={(e) => {
                      setRegistration({ ...registration, email: e.target.value });
                      setRegistrationError('');
                    }}
                    placeholder="nombre@carga-aerea.com"
                    className={inputClass}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="register-password"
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
                    id="register-password"
                    type="password"
                    autoComplete="new-password"
                    value={registration.password}
                    onChange={(e) => {
                      setRegistration({ ...registration, password: e.target.value });
                      setRegistrationError('');
                    }}
                    placeholder="••••••••"
                    className={inputClass}
                  />
                </div>
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <PasswordChecklist checks={passwordValidation.checks} />
                </div>
              </div>

              <div>
                <label
                  htmlFor="register-code"
                  className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500"
                >
                  Código Identificador de Autorización
                </label>
                <div className="relative">
                  <KeyRound
                    size={17}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    id="register-code"
                    type="text"
                    value={registration.authorizationCode}
                    onChange={(e) => {
                      setRegistration({
                        ...registration,
                        authorizationCode: e.target.value,
                      });
                      setRegistrationError('');
                    }}
                    placeholder="Código institucional"
                    className={`${inputClass} font-mono tracking-wider`}
                  />
                </div>
              </div>

              {registrationError && (
                <p className="animate-fade-in rounded-xl bg-[#C82333]/10 px-4 py-3 text-center text-sm font-bold text-[#C82333]">
                  {registrationError}
                </p>
              )}

              <button
                type="submit"
                className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-[#C82333] py-3 text-center font-semibold text-white transition hover:bg-[#a51b2a] active:scale-[0.99]"
              >
                <ShieldCheck size={18} />
                Registrar administrador
              </button>
            </form>
          )}
        </div>

        <button
          type="button"
          onClick={onGoToKiosk}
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
