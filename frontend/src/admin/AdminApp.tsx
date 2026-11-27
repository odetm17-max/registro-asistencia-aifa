import { useMemo, useState } from 'react';
import type { AdminTab } from '../types';
import { getAdminUser } from '../services/mockStorageService';
import { AdminLoginPage } from '../components/admin/AdminLoginPage';
import { AdminDashboardPage } from '../components/admin/AdminDashboardPage';
import { ForcePasswordChangeModal } from '../components/admin/ForcePasswordChangeModal';
import { getStoredToken, removeStoredToken } from '../services/apiClient';

const SESSION_KEY = 'cargo_admin_session_v1';

function hasStoredSession(): boolean {
  return !!(
    getStoredToken() &&
    (localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY))
  );
}

export function AdminApp() {
  const [adminAuthed, setAdminAuthed] = useState(hasStoredSession);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>('dashboard');
  const [adminKey, setAdminKey] = useState(0);
  const [pwVersion, setPwVersion] = useState(0);

  const adminUser = useMemo(
    () => (adminAuthed ? getAdminUser() : null),
    [adminAuthed, pwVersion],
  );

  const handleLoginSuccess = (remember: boolean) => {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    (remember ? localStorage : sessionStorage).setItem(SESSION_KEY, String(Date.now()));
    setAdminAuthed(true);
    setAdminInitialTab('dashboard');
    setAdminKey((k) => k + 1);
  };

  const handleLogout = () => {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    removeStoredToken();
    setAdminAuthed(false);
    setAdminInitialTab('dashboard');
  };


  return (
    <>
      {!adminAuthed && (
        <AdminLoginPage
          onSuccess={handleLoginSuccess}
          onCancel={handleLogout}
        />
      )}

      {adminAuthed && (
        <AdminDashboardPage
          key={adminKey}
          initialTab={adminInitialTab}
          onLogout={handleLogout}
        />
      )}

      {adminAuthed && adminUser?.mustChangePassword && (
        <ForcePasswordChangeModal
          username={adminUser.username}
          onComplete={() => setPwVersion((v) => v + 1)}
          onLogout={handleLogout}
        />
      )}
    </>
  );
}
