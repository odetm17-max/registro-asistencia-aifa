import { useState } from 'react';
import type { AdminTab } from '../../types';
import { AdminSidebar } from './AdminSidebar';
import { DashboardOverview } from './DashboardOverview';
import { EmployeeDirectory } from './EmployeeDirectory';
import { AttendanceReports } from './AttendanceReports';
import { ChangePasswordSettings } from './ChangePasswordSettings';
import { useServerClock } from '../../hooks/useServerClock';
import { getAdminUser } from '../../services/mockStorageService';

interface AdminDashboardPageProps {
  onExitToKiosk: () => void;
  onLogout: () => void;
  initialTab?: AdminTab;
}

const TAB_TITLES: Record<AdminTab, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Métricas analíticas del registro de asistencia en tiempo real',
  },
  employees: {
    title: 'Empleados',
    subtitle: 'Directorio y gestión del personal (alta, edición y estados)',
  },
  reports: {
    title: 'Reportes',
    subtitle: 'Auditoría de marcajes con fotoverificación y exportación Excel',
  },
  settings: {
    title: 'Configuración de Cuenta',
    subtitle: 'Seguridad de la sesión y cambio de contraseña del administrador',
  },
};

export function AdminDashboardPage({
  onExitToKiosk,
  onLogout,
  initialTab = 'dashboard',
}: AdminDashboardPageProps) {
  const [currentTab, setCurrentTab] = useState<AdminTab>(initialTab);
  const clock = useServerClock();

  const handleTabChange = (tab: AdminTab) => {
    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const meta = TAB_TITLES[currentTab];
  const initials = getAdminUser().username.slice(0, 2).toUpperCase();

  return (
    <div className="admin-shell">
      <AdminSidebar
        currentTab={currentTab}
        onTabChange={handleTabChange}
        onExitToKiosk={onExitToKiosk}
        onLogout={onLogout}
      />

      <main className="admin-main">
        <div className="admin-header">
          <div className="admin-header-titles">
            <p className="eyebrow">Administración</p>
            <h1 className="page-title">{meta.title}</h1>
            <p className="page-subtitle">{meta.subtitle}</p>
          </div>
          <div className="admin-header-meta">
            <span
              className="sync-chip"
              title="Fecha y hora del servidor"
            >
              <span className="sync-dot" />
              {clock.dateStr} {clock.timeStr}
            </span>
            <div className="avatar" aria-hidden="true">
              {initials}
            </div>
          </div>
        </div>

        <div className="admin-content">
          {currentTab === 'dashboard' && (
            <DashboardOverview onNavigate={handleTabChange} />
          )}
          {currentTab === 'employees' && <EmployeeDirectory />}
          {currentTab === 'reports' && <AttendanceReports />}
          {currentTab === 'settings' && <ChangePasswordSettings />}
        </div>
      </main>
    </div>
  );
}
