import { useState } from 'react';
import { AlertTriangle, FileDown } from 'lucide-react';
import type { AdminTab } from '../../types';
import { AdminSidebar } from './AdminSidebar';
import { DashboardOverview } from './DashboardOverview';
import { EmployeeDirectory } from './EmployeeDirectory';
import { AttendanceReports } from './AttendanceReports';
import { ChangePasswordSettings } from './ChangePasswordSettings';
import { ThemeToggle } from './ThemeToggle';
import { useServerClock } from '../../hooks/useServerClock';
import { getAdminUser } from '../../services/mockStorageService';
import { apiDownloadAttendanceExport } from '../../services/apiClient';
import { downloadBlob } from '../../utils/exportUtils';

interface AdminDashboardPageProps {
  onLogout: () => void;
  initialTab?: AdminTab;
}

const DELETION_NOTICE =
  'Se eliminará el registro cada 15 días, descarga el Excel antes de la primera quincena';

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
  const isReportsTab = currentTab === 'reports';
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  // Descarga el mes en curso (zona México) generado por Express con todos sus registros.
  const exportCurrentMonth = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const { blob, filename } = await apiDownloadAttendanceExport({
        month: clock.dateStr.slice(0, 7),
      });
      downloadBlob(blob, filename);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'No se pudo descargar el Excel.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="admin-shell">
      <AdminSidebar
        currentTab={currentTab}
        onTabChange={handleTabChange}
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
            <ThemeToggle />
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
          <div className="notice-banner animate-fade-in" role="note">
            <p className="notice-banner-text">
              <span className="notice-banner-icon">
                <AlertTriangle size={15} className="shrink-0" />
              </span>
              {DELETION_NOTICE}
            </p>
            <button
              type="button"
              disabled={exporting}
              onClick={() => {
                if (isReportsTab) {
                  void exportCurrentMonth();
                  return;
                }
                handleTabChange('reports');
              }}
              className="btn btn-wine btn-sm"
            >
              <FileDown size={14} />
              {isReportsTab
                ? exporting
                  ? 'Generando Excel…'
                  : 'Descargar Excel del mes'
                : 'Ir a Reportes / Descargar Excel'}
            </button>
          </div>
          {exportError && (
            <div className="alert-banner" role="alert">
              {exportError}
            </div>
          )}

          <div key={currentTab} className="view-enter">
            {currentTab === 'dashboard' && (
              <DashboardOverview onNavigate={handleTabChange} />
            )}
            {currentTab === 'employees' && <EmployeeDirectory />}
            {currentTab === 'reports' && <AttendanceReports />}
            {currentTab === 'settings' && <ChangePasswordSettings />}
          </div>
        </div>
      </main>
    </div>
  );
}
