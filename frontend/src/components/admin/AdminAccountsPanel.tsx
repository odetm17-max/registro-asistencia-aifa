import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  KeyRound,
  Loader2,
  PencilLine,
  RefreshCw,
  ShieldAlert,
  Users,
} from 'lucide-react';
import type { AdminUser } from '../../types';
import {
  apiListAdmins,
  apiResetAdminPassword,
  apiUpdateAdminEmail,
} from '../../services/apiClient';
import {
  ADMIN_EMAIL_DOMAIN,
  isCorporateAdminEmail,
  normalizeAdminEmail,
  validateAdminEmail,
} from '../../utils/adminValidation';
import { toServerClock } from '../../hooks/useServerClock';
import { formatDateEs } from '../../utils/exportUtils';

interface AdminAccountsPanelProps {
  /** Id del SUPERADMIN en sesión (no puede restablecerse a sí mismo). */
  currentAdminId: string;
}

function accessLabel(iso: string | null | undefined): string {
  if (!iso) return 'Sin accesos';
  const clock = toServerClock(new Date(iso));
  return `${formatDateEs(clock.dateStr)} ${clock.timeStr.slice(0, 5)}`;
}

/**
 * Administración de cuentas (solo SUPERADMIN): lista de administradores y
 * restablecimiento con contraseña temporal que se muestra una sola vez.
 */
export function AdminAccountsPanel({ currentAdminId }: AdminAccountsPanelProps) {
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [result, setResult] = useState<{ username: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);
  // Edición del correo corporativo
  const [editingEmailId, setEditingEmailId] = useState<string | null>(null);
  const [emailDraft, setEmailDraft] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [savingEmail, setSavingEmail] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setAdmins(await apiListAdmins());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo listar a los administradores.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reset = async (admin: AdminUser) => {
    setResettingId(admin.id);
    setError(null);
    setCopied(false);
    try {
      const response = await apiResetAdminPassword(admin.id);
      setResult({ username: response.username || admin.username, password: response.passwordTemporal });
      setConfirmId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo restablecer la contraseña.');
    } finally {
      setResettingId(null);
    }
  };

  const startEmailEdit = (admin: AdminUser) => {
    setEditingEmailId(admin.id);
    // Se propone usuario@carga-aerea.com si no tiene correo o no es corporativo
    setEmailDraft(
      isCorporateAdminEmail(admin.email)
        ? admin.email
        : `${admin.username.toLowerCase()}@${ADMIN_EMAIL_DOMAIN}`,
    );
    setEmailError(null);
    setNotice(null);
  };

  const saveEmail = async (admin: AdminUser) => {
    const validation = validateAdminEmail(emailDraft);
    if (validation) {
      setEmailError(validation);
      return;
    }
    setSavingEmail(true);
    setEmailError(null);
    try {
      const updated = await apiUpdateAdminEmail(admin.id, normalizeAdminEmail(emailDraft));
      setEditingEmailId(null);
      setNotice(`Correo de ${updated.username} actualizado a ${updated.email}. Ya puede iniciar sesión con él.`);
      await load();
    } catch (err) {
      setEmailError(err instanceof Error ? err.message : 'No se pudo actualizar el correo.');
    } finally {
      setSavingEmail(false);
    }
  };

  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="panel panel--roomy" style={{ gridColumn: '1 / -1' }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="panel-title flex items-center gap-2">
            <Users size={18} />
            Administradores
          </h3>
          <p className="panel-subtitle">
            Restablezca el acceso de un administrador: se genera una contraseña temporal que
            deberá cambiar al iniciar sesión. Queda registrado en la bitácora de auditoría.
          </p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Actualizar
        </button>
      </div>

      {result && (
        <div className="mt-4 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50 p-4" role="status">
          <p className="flex items-center gap-2 text-sm font-bold text-amber-800">
            <ShieldAlert size={16} />
            Contraseña temporal de {result.username} — se muestra una sola vez
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <code className="rounded-lg bg-white px-3 py-2 font-mono text-lg font-extrabold tracking-wider text-[#1D2659]">
              {result.password}
            </code>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => void copy()}>
              <Copy size={14} />
              {copied ? 'Copiada' : 'Copiar'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setResult(null)}>
              Ocultar
            </button>
          </div>
          <p className="mt-2 text-xs font-semibold text-amber-800">
            Entréguela en persona. No se guarda en ningún lugar y no podrá volver a consultarse.
          </p>
        </div>
      )}

      {error && (
        <p className="form-alert err mt-4" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="form-alert ok mt-4" role="status">
          {notice}
        </p>
      )}
      {admins.some((admin) => admin.email && !isCorporateAdminEmail(admin.email)) && (
        <p className="form-alert err mt-4" role="note">
          Hay correos fuera de @{ADMIN_EMAIL_DOMAIN}. Esas cuentas solo pueden entrar con su usuario
          hasta que se corrija el correo.
        </p>
      )}

      <div className="table-wrap mt-4">
        <div className="table-scroll scrollbar-thin">
          <table style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th>Usuario</th>
                <th>Correo</th>
                <th>Rol</th>
                <th>Último acceso</th>
                <th>Estado</th>
                <th className="th-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading && admins.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty-cell">
                    <Loader2 size={14} className="mr-2 inline animate-spin" />
                    Cargando administradores…
                  </td>
                </tr>
              )}
              {admins.map((admin) => {
                const isSelf = admin.id === currentAdminId;
                return (
                  <tr key={admin.id}>
                    <td className="cell-strong font-mono">
                      {admin.username}
                      {isSelf && <span className="ml-2 text-xs font-semibold text-slate-400">(usted)</span>}
                    </td>
                    <td>
                      {editingEmailId === admin.id ? (
                        <div className="flex flex-col gap-1.5">
                          <input
                            type="email"
                            value={emailDraft}
                            onChange={(e) => {
                              setEmailDraft(e.target.value);
                              setEmailError(null);
                            }}
                            aria-label={`Correo corporativo de ${admin.username}`}
                            className="filter-input"
                            placeholder={`nombre@${ADMIN_EMAIL_DOMAIN}`}
                          />
                          {emailError && (
                            <span className="text-xs font-semibold text-red-700">{emailError}</span>
                          )}
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={savingEmail}
                              onClick={() => void saveEmail(admin)}
                            >
                              {savingEmail && <Loader2 size={13} className="animate-spin" />}
                              Guardar
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={savingEmail}
                              onClick={() => setEditingEmailId(null)}
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span>{admin.email || 'Sin correo'}</span>
                          {admin.email && !isCorporateAdminEmail(admin.email) && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold uppercase text-amber-800"
                              title={`Fuera del dominio @${ADMIN_EMAIL_DOMAIN}`}
                            >
                              <AlertTriangle size={10} />
                              No corporativo
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => startEmailEdit(admin)}
                            className="icon-btn"
                            aria-label={`Editar el correo de ${admin.username}`}
                            title="Editar correo"
                          >
                            <PencilLine size={14} />
                          </button>
                        </div>
                      )}
                    </td>
                    <td>{admin.rol}</td>
                    <td className="cell-mono">{accessLabel(admin.ultimoAcceso)}</td>
                    <td>
                      {!admin.activo
                        ? 'Desactivado'
                        : admin.mustChangePassword
                          ? 'Cambio de contraseña pendiente'
                          : 'Activo'}
                    </td>
                    <td>
                      <div className="cell-actions">
                        {isSelf ? (
                          <span className="text-xs font-semibold text-slate-400">Use “Cambio de Contraseña”</span>
                        ) : confirmId === admin.id ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-wine btn-sm"
                              disabled={resettingId === admin.id}
                              onClick={() => void reset(admin)}
                            >
                              {resettingId === admin.id && <Loader2 size={13} className="animate-spin" />}
                              Confirmar
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              disabled={resettingId === admin.id}
                              onClick={() => setConfirmId(null)}
                            >
                              Cancelar
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => {
                              setConfirmId(admin.id);
                              setResult(null);
                            }}
                          >
                            <KeyRound size={13} />
                            Restablecer contraseña
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
