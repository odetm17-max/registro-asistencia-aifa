import { useMemo, useState } from 'react';
import type { AdminTab, AppView } from './types';
import { KioskPage } from './components/kiosk/KioskPage';
import { AdminDashboardPage } from './components/admin/AdminDashboardPage';
import { AdminLoginPage } from './components/admin/AdminLoginPage';
import { ForcePasswordChangeModal } from './components/admin/ForcePasswordChangeModal';
import { getAdminUser } from './services/mockStorageService';

const SESSION_KEY = 'cargo_admin_session_v1';

function hasStoredSession(): boolean {
  return !!(
    localStorage.getItem(SESSION_KEY) ||
    sessionStorage.getItem(SESSION_KEY)
  );
}

export default function App() {
  const [view, setView] = useState<AppView>('kiosk');
  const [adminAuthed, setAdminAuthed] = useState(hasStoredSession);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>('dashboard');
  const [adminKey, setAdminKey] = useState(0);
  const [pwVersion, setPwVersion] = useState(0);

  const adminUser = useMemo(
    () => (adminAuthed ? getAdminUser() : null),
    [adminAuthed, pwVersion],
  );

  const handleGoToAdmin = (tab?: AdminTab) => {
    if (tab) setAdminInitialTab(tab);
    if (adminAuthed) {
      setView('admin');
      setAdminKey((k) => k + 1);
    } else {
      setView('login');
    }
  };

  const handleLoginSuccess = (remember: boolean) => {
    (remember ? localStorage : sessionStorage).setItem(
      SESSION_KEY,
      String(Date.now()),
    );
    setAdminAuthed(true);
    setView('admin');
    setAdminKey((k) => k + 1);
  };

  const handleLogout = () => {
    localStorage.removeItem(SESSION_KEY);
    sessionStorage.removeItem(SESSION_KEY);
    setAdminAuthed(false);
    setView('kiosk');
  };

  return (
    <>
      {view === 'login' && (
        <AdminLoginPage
          onSuccess={handleLoginSuccess}
          onCancel={() => setView('kiosk')}
        />
      )}

      {view === 'kiosk' && <KioskPage onGoToAdmin={handleGoToAdmin} />}

      {view === 'admin' && (
        <AdminDashboardPage
          key={adminKey}
          initialTab={adminInitialTab}
          onExitToKiosk={() => setView('kiosk')}
          onLogout={handleLogout}
        />
      )}

      {view === 'admin' && adminUser?.mustChangePassword && (
        <ForcePasswordChangeModal
          username={adminUser.username}
          onComplete={() => setPwVersion((v) => v + 1)}
          onLogout={handleLogout}
        />
      )}
    </>
  );
}
