import { useState } from 'react';
import type { FormEvent } from 'react';
import {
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
import { ThemeToggle } from './ThemeToggle';
import { validatePasswordSecurity } from '../../utils/passwordSecurity';
import { validateAdminEmail, validateLoginIdentifier } from '../../utils/adminValidation';
import { PasswordToggleButton } from './PasswordToggleButton';

interface AdminLoginPageProps {
  onSuccess: (remember: boolean) => void;
  onCancel: () => void;
  /** Aviso de sesión cerrada por el servidor (401, cuenta desactivada…). */
  notice?: string | null;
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
  notice,
}: AdminLoginPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [pendingUser, setPendingUser] = useState<AdminUser | null>(null);
  const [registration, setRegistration] = useState<RegistrationForm>(
    EMPTY_REGISTRATION,
  );
  const [registrationError, setRegistrationError] = useState('');
  const [registrationSuccess, setRegistrationSuccess] = useState('');
  // Las contraseñas siempre inician ocultas
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);

  const passwordValidation = validatePasswordSecurity(registration.password);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    // Usuario o correo corporativo (@carga-aerea.com); misma regla que Express
    const identifierError = validateLoginIdentifier(identifier);
    if (identifierError) {
      setError(identifierError);
      return;
    }
    if (!password) {
      setError('Ingrese su contraseña.');
      return;
    }
    try {
      const user = await authenticateAdmin(identifier, password, remember);
      if (!user) {
        setError('Credenciales incorrectas. Verifique su usuario o correo y la contraseña.');
        return;
      }
      if (user.mustChangePassword) {
        setPendingUser(user);
        return;
      }
      onSuccess(remember);
    } catch (loginError) {
      setError(
        loginError instanceof Error
          ? loginError.message
          : 'No se pudo completar el inicio de sesión.',
      );
    }
  };

  const handleRegistration = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setRegistrationError('');
    setRegistrationSuccess('');
    const emailError = validateAdminEmail(registration.email);
    if (emailError) {
      setRegistrationError(emailError);
      return;
    }
    if (!passwordValidation.isValid) {
      setRegistrationError('La contraseña no cumple con las reglas de seguridad.');
      return;
    }
    const result = await registerAdminUser(registration);
    if (!result.ok) {
      setRegistrationError(result.error);
      return;
    }
    // El login acepta usuario o correo; se propone el usuario recién creado
    setIdentifier(result.user.username);
    setPassword('');
    setShowRegisterPassword(false);
    setRegistration(EMPTY_REGISTRATION);
    setRegistrationSuccess(
      'Administrador registrado correctamente. Inicie sesión con su usuario o su correo @carga-aerea.com.',
    );
    setMode('login');
  };

  const inputClass = 'field-input';

  return (
    <div className="auth-shell">
      <div className="auth-topbar">
        <ThemeToggle />
      </div>

      <div className="auth-card">
        <BrandLogo
          className="h-12"
          wrapperClassName="logo-plate auth-logo mx-auto"
        />
        <div className="auth-eyebrow">
          <span className="eyebrow">Acceso Administrativo</span>
        </div>
        <h1 className="auth-title">
          {mode === 'login' ? 'Bienvenido de nuevo' : 'Registrar administrador'}
        </h1>
        <p className="auth-subtitle">
          {mode === 'login'
            ? 'Ingresa tus credenciales para administrar la asistencia del personal'
            : 'El alta requiere un código institucional de autorización'}
        </p>

        <div className="segmented" data-active={mode} role="tablist">
          <span className="segmented-thumb" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => {
              setMode('login');
              setRegistrationError('');
              setRegistrationSuccess('');
            }}
            className={`segmented-btn ${mode === 'login' ? 'is-active' : ''}`}
          >
            <LogIn size={15} />
            Iniciar sesión
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => {
              setMode('register');
              setError('');
            }}
            className={`segmented-btn ${mode === 'register' ? 'is-active' : ''}`}
          >
            <UserPlus size={15} />
            Registrar
          </button>
        </div>

        {notice && mode === 'login' && (
          <p className="form-alert err" role="alert">
            {notice}
          </p>
        )}

        {mode === 'login' ? (
          <form key="login" onSubmit={handleSubmit} className="auth-form">
            <div>
              <label htmlFor="login-identifier" className="field-label">
                Usuario o correo
              </label>
              <div className="field">
                <Mail size={17} className="field-icon" />
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    setError('');
                  }}
                  placeholder="usuario o nombre@carga-aerea.com"
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="field-label">
                Contraseña
              </label>
              <div className="field">
                <Lock size={17} className="field-icon" />
                <input
                  id="login-password"
                  type={showLoginPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setError('');
                  }}
                  placeholder="••••••••"
                  className={`${inputClass} has-toggle`}
                />
                <PasswordToggleButton
                  visible={showLoginPassword}
                  onToggle={() => setShowLoginPassword((v) => !v)}
                />
              </div>
            </div>

            {error && <p className="form-alert err">{error}</p>}

            {registrationSuccess && (
              <p className="form-alert ok">{registrationSuccess}</p>
            )}

            <div className="auth-row">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                />
                Recordarme
              </label>
              <button
                type="button"
                onClick={() => setRecoveryOpen(true)}
                className="link-btn"
              >
                ¿Olvidaste tu contraseña?
              </button>
            </div>

            <button type="submit" className="btn btn-primary auth-submit">
              <LogIn size={18} />
              Iniciar sesión
            </button>
          </form>
        ) : (
          <form key="register" onSubmit={handleRegistration} className="auth-form">
            <div>
              <label htmlFor="register-username" className="field-label">
                Nombre de usuario
              </label>
              <div className="field">
                <UserPlus size={17} className="field-icon" />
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
              <label htmlFor="register-email" className="field-label">
                Correo electrónico
              </label>
              <div className="field">
                <Mail size={17} className="field-icon" />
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
                  aria-describedby="register-email-hint"
                />
              </div>
              <p id="register-email-hint" className="mt-1.5 text-xs font-semibold text-slate-500">
                Solo correos corporativos @carga-aerea.com.
              </p>
            </div>

            <div>
              <label htmlFor="register-password" className="field-label">
                Contraseña
              </label>
              <div className="field">
                <Lock size={17} className="field-icon" />
                <input
                  id="register-password"
                  type={showRegisterPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={registration.password}
                  onChange={(e) => {
                    setRegistration({ ...registration, password: e.target.value });
                    setRegistrationError('');
                  }}
                  placeholder="••••••••"
                  className={`${inputClass} has-toggle`}
                />
                <PasswordToggleButton
                  visible={showRegisterPassword}
                  onToggle={() => setShowRegisterPassword((v) => !v)}
                />
              </div>
              <div className="pw-panel" style={{ marginTop: 12 }}>
                <PasswordChecklist checks={passwordValidation.checks} />
              </div>
            </div>

            <div>
              <label htmlFor="register-code" className="field-label">
                Código Identificador de Autorización
              </label>
              <div className="field">
                <KeyRound size={17} className="field-icon" />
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
                  className={`${inputClass} field-input--mono`}
                />
              </div>
            </div>

            {registrationError && (
              <p className="form-alert err">{registrationError}</p>
            )}

            <button type="submit" className="btn btn-wine auth-submit">
              <ShieldCheck size={18} />
              Registrar administrador
            </button>
          </form>
        )}
      </div>

      {recoveryOpen && (
        <PasswordRecoveryModal onClose={() => setRecoveryOpen(false)} />
      )}

      {pendingUser && (
        <ForcePasswordChangeModal
          username={pendingUser.username}
          // La contraseña temporal es la que se acaba de usar para iniciar sesión
          currentPassword={password}
          onComplete={() => onSuccess(remember)}
          onLogout={onCancel}
        />
      )}
    </div>
  );
}
