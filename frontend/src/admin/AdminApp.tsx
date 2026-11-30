import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AdminTab } from '../types';
import {
  clearAdminBrowserData,
  getAdminUser,
  syncAdminProfileFromBackend,
} from '../services/mockStorageService';
import { AdminLoginPage } from '../components/admin/AdminLoginPage';
import { AdminDashboardPage } from '../components/admin/AdminDashboardPage';
import { ForcePasswordChangeModal } from '../components/admin/ForcePasswordChangeModal';
import {
  ADMIN_PASSWORD_CHANGE_REQUIRED,
  ADMIN_SESSION_EXPIRED,
  ApiError,
  adminSessionEvents,
  getStoredToken,
  removeStoredToken,
} from '../services/apiClient';

const SESSION_KEY = 'cargo_admin_session_v1';
const EXPIRED_NOTICE =
  'Su sesión expiró o la cuenta fue desactivada. Inicie sesión nuevamente.';

const ADMIN_TABS: AdminTab[] = ['dashboard', 'employees', 'reports', 'settings'];

/** Pestaña pedida en la URL (?tab=employees al volver del registro facial). */
function tabFromUrl(): AdminTab {
  const tab = new URLSearchParams(window.location.search).get('tab');
  return ADMIN_TABS.includes(tab as AdminTab) ? (tab as AdminTab) : 'dashboard';
}

function hasStoredSession(): boolean {
  return !!(
    getStoredToken() &&
    (localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY))
  );
}

export function AdminApp() {
  const [adminAuthed, setAdminAuthed] = useState(hasStoredSession);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>(tabFromUrl);
  const [adminKey, setAdminKey] = useState(0);
  const [pwVersion, setPwVersion] = useState(0);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const adminUser = useMemo(
    () => (adminAuthed ? getAdminUser() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [adminAuthed, pwVersion],
  );

  const handleLogout = useCallback((notice?: string) => {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    removeStoredToken();
    // No dejar perfil ni padrón de empleados en el navegador
    clearAdminBrowserData();
    setAdminAuthed(false);
    setAdminInitialTab('dashboard');
    setSessionNotice(notice ?? null);
  }, []);

  const refreshProfile = useCallback(async () => {
    try {
      await syncAdminProfileFromBackend();
      setPwVersion((v) => v + 1);
    } catch (error) {
      // 401: el evento de sesión expirada ya cierra la sesión. Otros errores
      // (servidor caído) conservan el perfil en caché.
      if (error instanceof ApiError && error.status === 401) handleLogout(EXPIRED_NOTICE);
    }
  }, [handleLogout]);

  // Al abrir (o restaurar) la sesión se valida el token y el perfil contra la BD.
  useEffect(() => {
    if (adminAuthed) void refreshProfile();
  }, [adminAuthed, refreshProfile]);

  // Cualquier 401 o 403 DEBE_CAMBIAR_PASSWORD de Express en cualquier pantalla.
  useEffect(() => {
    const onExpired = () => handleLogout(EXPIRED_NOTICE);
    const onChangeRequired = () => void refreshProfile();
    adminSessionEvents.addEventListener(ADMIN_SESSION_EXPIRED, onExpired);
    adminSessionEvents.addEventListener(ADMIN_PASSWORD_CHANGE_REQUIRED, onChangeRequired);
    return () => {
      adminSessionEvents.removeEventListener(ADMIN_SESSION_EXPIRED, onExpired);
      adminSessionEvents.removeEventListener(ADMIN_PASSWORD_CHANGE_REQUIRED, onChangeRequired);
    };
  }, [handleLogout, refreshProfile]);

  const handleLoginSuccess = (remember: boolean) => {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, String(Date.now()));
    setSessionNotice(null);
    setAdminAuthed(true);
    setAdminInitialTab('dashboard');
    setAdminKey((k) => k + 1);
  };

  return (
    <>
      {!adminAuthed && (
        <AdminLoginPage
          notice={sessionNotice}
          onSuccess={handleLoginSuccess}
          onCancel={() => handleLogout()}
        />
      )}

      {adminAuthed && (
        <AdminDashboardPage
          key={adminKey}
          initialTab={adminInitialTab}
          onLogout={() => handleLogout()}
        />
      )}

      {adminAuthed && adminUser?.mustChangePassword && (
        <ForcePasswordChangeModal
          username={adminUser.username}
          onComplete={() => setPwVersion((v) => v + 1)}
          onLogout={() => handleLogout()}
        />
      )}
    </>
  );
}
