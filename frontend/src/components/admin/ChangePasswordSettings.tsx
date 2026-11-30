import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  Clock3,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import {
  getAdminUser,
  syncAdminProfileFromBackend,
  updateAdminPassword,
} from '../../services/mockStorageService';
import { validatePasswordSecurity } from '../../utils/passwordSecurity';
import { PasswordChecklist } from './PasswordChecklist';
import { formatDateEs } from '../../utils/exportUtils';
import { toServerClock } from '../../hooks/useServerClock';
import { AdminAccountsPanel } from './AdminAccountsPanel';
import { PasswordToggleButton } from './PasswordToggleButton';

/** Instante ISO como fecha y hora de México. */
function mexicoDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Primer acceso';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const clock = toServerClock(date);
  return `${formatDateEs(clock.dateStr)} ${clock.timeStr.slice(0, 5)}`;
}

export function ChangePasswordSettings() {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [version, setVersion] = useState(0);

  const [saving, setSaving] = useState(false);
  // Las contraseñas siempre inician ocultas
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const adminUser = useMemo(
    () => getAdminUser(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [version],
  );

  // Datos de la cuenta siempre desde PostgreSQL (email, rol, último acceso)
  useEffect(() => {
    void syncAdminProfileFromBackend()
      .then(() => setVersion((v) => v + 1))
      .catch(() => undefined);
  }, []);

  const validation = validatePasswordSecurity(newPassword);
  const matches = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmit =
    validation.isValid && matches && currentPassword.length > 0;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) return;
    if (newPassword === currentPassword) {
      setError('La nueva contraseña debe ser diferente a la actual.');
      return;
    }
    setSaving(true);
    try {
      // Express verifica la contraseña actual (bcrypt) y la política
      await updateAdminPassword(newPassword, currentPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError(null);
      setSuccess(true);
      setVersion((v) => v + 1);
    } catch (err) {
      setSuccess(false);
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la contraseña.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass = 'field-input field-input--lg';

  return (
    <div className="admin-stack">
      {success && (
        <div className="success-banner" role="status">
          <CheckCircle2 size={22} className="shrink-0" />
          <p>
            Contraseña actualizada correctamente. Su nueva contraseña quedó
            activa para los próximos inicios de sesión.
          </p>
        </div>
      )}

      <div className="settings-grid">
        <div className="panel">
          <h3 className="panel-title">Configuración de Cuenta</h3>
          <div className="info-list">
            <div className="info-row">
              <span className="info-row-icon">
                <User size={18} />
              </span>
              <div className="min-w-0">
                <p className="info-row-label">Usuario</p>
                <p className="info-row-value font-mono">{adminUser.username}</p>
              </div>
            </div>
            <div className="info-row">
              <span className="info-row-icon">
                <Mail size={18} />
              </span>
              <div className="min-w-0">
                <p className="info-row-label">Correo</p>
                <p className="info-row-value">{adminUser.email || 'Sin correo registrado'}</p>
              </div>
            </div>
            <div className="info-row">
              <span className="info-row-icon">
                <Clock3 size={18} />
              </span>
              <div className="min-w-0">
                <p className="info-row-label">Acceso anterior · Rol</p>
                <p className="info-row-value">
                  {mexicoDateTime(adminUser.ultimoAcceso)} · {adminUser.rol ?? 'ADMIN'}
                </p>
              </div>
            </div>
            <div className="info-row">
              <span
                className={`info-row-icon ${
                  adminUser.mustChangePassword ? 'err' : 'ok'
                }`}
              >
                <ShieldCheck size={18} />
              </span>
              <div className="min-w-0">
                <p className="info-row-label">Estado de seguridad</p>
                <p
                  className={`info-row-value ${
                    adminUser.mustChangePassword ? 'err' : 'ok'
                  }`}
                >
                  {adminUser.mustChangePassword
                    ? 'Cambio de contraseña pendiente'
                    : 'Contraseña configurada'}
                </p>
              </div>
            </div>
            <p className="info-foot">
              Última actualización:{' '}
              {formatDateEs(adminUser.updatedAt.slice(0, 10))}
            </p>
          </div>
        </div>

        <div className="panel panel--roomy">
          <h3 className="panel-title">Cambio de Contraseña</h3>
          <p className="panel-subtitle">
            Configure una nueva contraseña para el acceso al panel de
            administración.
          </p>

          <form onSubmit={handleSubmit} className="settings-form">
            <div className="flex flex-col gap-4">
              <div>
                <label htmlFor="settings-current-password" className="field-label field-label--lg">
                  Contraseña Actual
                </label>
                <div className="field">
                  <Lock size={18} className="field-icon" />
                  <input
                    id="settings-current-password"
                    type={showCurrentPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => {
                      setCurrentPassword(e.target.value);
                      setError(null);
                      setSuccess(false);
                    }}
                    placeholder="••••••••"
                    className={`${inputClass} has-toggle`}
                  />
                <PasswordToggleButton
                  visible={showCurrentPassword}
                  onToggle={() => setShowCurrentPassword((v) => !v)}
                />
                </div>
              </div>

              <div>
                <label htmlFor="settings-new-password" className="field-label field-label--lg">
                  Nueva Contraseña
                </label>
                <div className="field">
                  <KeyRound size={18} className="field-icon" />
                  <input
                    id="settings-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setError(null);
                      setSuccess(false);
                    }}
                    placeholder="••••••••"
                    className={`${inputClass} has-toggle`}
                  />
                <PasswordToggleButton
                  visible={showNewPassword}
                  onToggle={() => setShowNewPassword((v) => !v)}
                />
                </div>
              </div>

              <div>
                <label htmlFor="settings-confirm-password" className="field-label field-label--lg">
                  Confirmar Nueva Contraseña
                </label>
                <div className="field">
                  <KeyRound size={18} className="field-icon" />
                  <input
                    id="settings-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError(null);
                      setSuccess(false);
                    }}
                    placeholder="••••••••"
                    className={`${inputClass} has-toggle`}
                  />
                <PasswordToggleButton
                  visible={showConfirmPassword}
                  onToggle={() => setShowConfirmPassword((v) => !v)}
                />
                </div>
              </div>

              {error && <p className="form-alert err">{error}</p>}

              <button
                type="submit"
                disabled={!canSubmit || saving}
                className="btn btn-primary btn-lg btn-block"
              >
                <ShieldCheck size={20} />
                {saving ? 'Guardando…' : 'Guardar nueva contraseña'}
              </button>
            </div>

            <div className="pw-panel">
              <p className="pw-panel-title">Parámetros de seguridad</p>
              <PasswordChecklist checks={validation.checks} />
              <div className="pw-panel-divider">
                <p className={`pw-check ${matches ? 'is-pass' : ''}`}>
                  <span className="pw-check-icon" aria-hidden="true">
                    <X size={12} strokeWidth={3} className="pw-x" />
                    <Check size={12} strokeWidth={3} className="pw-ok" />
                  </span>
                  Las contraseñas coinciden
                </p>
              </div>
            </div>
          </form>
        </div>

        {adminUser.rol === 'SUPERADMIN' && adminUser.id && (
          <AdminAccountsPanel currentAdminId={adminUser.id} />
        )}
      </div>
    </div>
  );
}
