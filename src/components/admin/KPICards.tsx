import { CheckCircle2, ClipboardCheck, UserRound, UserRoundX } from 'lucide-react';

interface KPICardsProps {
  totalEmployees: number;
  activeEmployees: number;
  inactiveEmployees: number;
  todayRecords: number;
}

export function KPICards({
  totalEmployees,
  activeEmployees,
  inactiveEmployees,
  todayRecords,
}: KPICardsProps) {
  const cards = [
    {
      label: 'Total Empleados',
      value: totalEmployees,
      icon: UserRound,
      iconClass: 'navy',
      accentClass: '',
    },
    {
      label: 'Activos',
      value: activeEmployees,
      icon: CheckCircle2,
      iconClass: 'ok',
      accentClass: 'stat-card--ok',
    },
    {
      label: 'Inactivos',
      value: inactiveEmployees,
      icon: UserRoundX,
      iconClass: 'wine',
      accentClass: 'stat-card--wine',
    },
    {
      label: 'Marcajes Hoy',
      value: todayRecords,
      icon: ClipboardCheck,
      iconClass: 'warn',
      accentClass: 'stat-card--warn',
    },
  ];

  return (
    <div className="stat-grid">
      {cards.map(({ label, value, icon: Icon, iconClass, accentClass }) => (
        <div key={label} className={`stat-card ${accentClass}`}>
          <div className="stat-card-top">
            <div>
              <p className="stat-label">{label}</p>
              <p className="stat-value">{value}</p>
            </div>
            <div className={`stat-icon ${iconClass}`}>
              <Icon size={22} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
