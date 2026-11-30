import type { CSSProperties } from 'react';
import {
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Settings,
  Users,
} from 'lucide-react';
import type { AdminTab } from '../../types';
import { BrandLogo } from '../BrandLogo';
import { getAdminUser } from '../../services/mockStorageService';

interface AdminSidebarProps {
  currentTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onLogout: () => void;
}

const NAV_ITEMS: Array<{
  id: AdminTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'employees', label: 'Empleados', icon: Users },
  { id: 'reports', label: 'Reportes', icon: ClipboardList },
  { id: 'settings', label: 'Configuración', icon: Settings },
];

function initialsFor(username: string): string {
  return username.slice(0, 2).toUpperCase();
}

export function AdminSidebar({
  currentTab,
  onTabChange,
  onLogout,
}: AdminSidebarProps) {
  const admin = getAdminUser();
  const initials = initialsFor(admin.username);
  const activeIndex = Math.max(
    0,
    NAV_ITEMS.findIndex((item) => item.id === currentTab),
  );

  return (
    <aside className="admin-sidebar">
      <div className="admin-sidebar-brand">
        <BrandLogo wrapperClassName="logo-plate" className="h-9 md:h-10" />
      </div>

      <nav className="admin-nav">
        <p className="admin-nav-label">Menú</p>
        <div
          className="admin-nav-list"
          style={{ '--nav-index': activeIndex } as CSSProperties}
        >
          <span className="admin-nav-indicator" aria-hidden="true" />
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = currentTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                aria-current={isActive ? 'page' : undefined}
                className={`admin-nav-item ${isActive ? 'active' : ''}`}
              >
                <Icon size={18} strokeWidth={isActive ? 2.2 : 1.9} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <div className="admin-profile">
        <div className="admin-profile-card">
          <div className="avatar">{initials}</div>
          <div className="admin-profile-info">
            <p className="admin-profile-name">{admin.nombre || admin.username || 'Administrador'}</p>
            <p className="admin-profile-email">
              {admin.email || (admin.rol === 'SUPERADMIN' ? 'Superadministrador' : 'Administrador')}
            </p>
          </div>
        </div>
        <button type="button" onClick={onLogout} className="admin-logout">
          <LogOut size={15} />
          Cerrar sesión
        </button>
      </div>
    </aside>
  );
}
