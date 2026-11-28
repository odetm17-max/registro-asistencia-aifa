import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  Clock3,
  Radio,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  EVENT_TYPE_LABELS,
  LATE_MINUTES_UNAVAILABLE,
  lateMinutesOrNull,
  type AdminTab,
  type AttendanceRecord,
} from '../../types';
import {
  EVENT_SEQUENCE,
  getAttendanceRecords,
  getEmployees,
} from '../../services/mockStorageService';
import { useServerClock } from '../../hooks/useServerClock';
import { KPICards } from './KPICards';
import { AttendanceEvidenceImage } from './AttendanceEvidenceImage';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { formatDateEs } from '../../utils/exportUtils';

interface DashboardOverviewProps {
  onNavigate: (tab: AdminTab) => void;
}

// Tokens de tema (ver index.css): se adaptan a claro / oscuro.
const EVENT_COLORS: Record<string, string> = {
  ENTRADA: 'var(--event-entrada, #1C2A52)',
  SALIDA_A_COMER: 'var(--event-comida, #C82333)',
  REGRESO_DE_COMIDA: 'var(--event-regreso, #B45309)',
  SALIDA: 'var(--event-salida, #1C2438)',
};

const HOURS = Array.from({ length: 15 }, (_, i) => i + 6);

export function DashboardOverview({ onNavigate }: DashboardOverviewProps) {
  const clock = useServerClock();
  const [tick, setTick] = useState(0);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);

  useEffect(() => {
    const interval = window.setInterval(() => setTick((t) => t + 1), 4000);
    return () => window.clearInterval(interval);
  }, []);

  const {
    employees,
    todayRecords,
    hourly,
    distribution,
    latestRecords,
    lateCount,
    lateMinutes,
    lateMinutesAvailable,
  } = useMemo(() => {
      const allEmployees = getEmployees();
      const today = getAttendanceRecords({ dateExact: clock.dateStr });

      const hourlyCounts = new Map<number, number>();
      for (const record of today) {
        const hour = Number(record.time.slice(0, 2));
        hourlyCounts.set(hour, (hourlyCounts.get(hour) ?? 0) + 1);
      }

      const distributionCounts = EVENT_SEQUENCE.map((event) => ({
        event,
        count: today.filter((r) => r.eventType === event).length,
      }));
      const delayedRecords = today.filter(
        (record) => record.punctualityStatus === 'RETARDO',
      );

      return {
        employees: allEmployees,
        todayRecords: today,
        hourly: hourlyCounts,
        distribution: distributionCounts,
        latestRecords: getAttendanceRecords().slice(0, 5),
        lateCount: delayedRecords.length,
        lateMinutes: delayedRecords.reduce((total, record) => {
          const minutes = lateMinutesOrNull(record.lateMinutes);
          return minutes === null ? total : total + minutes;
        }, 0),
        lateMinutesAvailable:
          delayedRecords.length > 0 &&
          delayedRecords.every(
            (record) => lateMinutesOrNull(record.lateMinutes) !== null,
          ),
      };
    }, [tick, clock.dateStr]);

  const activeCount = employees.filter((e) => e.status === 'ACTIVO').length;
  const inactiveCount = employees.length - activeCount;
  const maxHourly = Math.max(1, ...hourly.values());
  const totalDistribution = Math.max(
    1,
    distribution.reduce((acc, d) => acc + d.count, 0),
  );

  let gradientCursor = 0;
  const donutGradient = distribution
    .map(({ event, count }) => {
      const from = (gradientCursor / totalDistribution) * 100;
      gradientCursor += count;
      const to = (gradientCursor / totalDistribution) * 100;
      return `${EVENT_COLORS[event]} ${from}% ${to}%`;
    })
    .join(', ');

  return (
    <div>
      <div className="kpi-row">
        <KPICards
          totalEmployees={employees.length}
          activeEmployees={activeCount}
          inactiveEmployees={inactiveCount}
          todayRecords={todayRecords.length}
        />

        <div className="stat-grid">
          <div className="stat-card stat-card--wine">
            <div className="stat-card-top">
              <div>
                <p className="stat-label">Retardos</p>
                <p className="stat-value">{lateCount}</p>
                <p className="stat-foot">
                  {lateMinutesAvailable
                    ? `${lateMinutes} min acumulados`
                    : lateCount > 0
                      ? `Minutos de retardo: ${LATE_MINUTES_UNAVAILABLE}`
                      : '0 min acumulados'}
                </p>
              </div>
              <div className="stat-icon wine">
                <AlertTriangle size={22} />
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="dash-grid">
        <div className="dash-stack">
          <div className="chart-card">
            <div className="chart-head">
              <h3 className="chart-title">
                <TrendingUp size={16} />
                Marcajes por hora · hoy
              </h3>
              <span className="chip chip-navy">{formatDateEs(clock.dateStr)}</span>
            </div>
            <div className="chart-bars">
              {HOURS.map((hour) => {
                const count = hourly.get(hour) ?? 0;
                const height = (count / maxHourly) * 100;
                const hourLabel = `${String(hour).padStart(2, '0')}:00`;
                const tip = `${hourLabel} · ${count} ${count === 1 ? 'marcaje' : 'marcajes'}`;
                return (
                  <div
                    key={hour}
                    className="bar-col"
                    tabIndex={0}
                    aria-label={tip}
                  >
                    <span className="bar-tip" aria-hidden="true">
                      {tip}
                    </span>
                    <span
                      className="bar-count"
                      style={{ visibility: count > 0 ? 'visible' : 'hidden' }}
                    >
                      {count}
                    </span>
                    <div
                      className={`bar ${count === 0 ? 'empty' : ''}`}
                      style={{ height: `${Math.max(count > 0 ? height : 4, 4)}%` }}
                    />
                    <span className="bar-label">
                      {String(hour).padStart(2, '0')}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="dash-duo">
            <div className="chart-card">
              <h3 className="chart-title">
                <Clock3 size={16} />
                Distribución de jornada
              </h3>
              <div className="donut-row">
                <div
                  className="donut"
                  style={{ background: `conic-gradient(${donutGradient})` }}
                >
                  <div className="donut-hole">
                    <span className="donut-value">{todayRecords.length}</span>
                    <span className="donut-label">marcajes</span>
                  </div>
                </div>
                <ul className="legend">
                  {distribution.map(({ event, count }) => (
                    <li key={event} className="legend-item">
                      <span
                        className="legend-swatch"
                        style={{ backgroundColor: EVENT_COLORS[event] }}
                      />
                      {EVENT_TYPE_LABELS[event]}
                      <span className="legend-count">{count}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="chart-card">
              <h3 className="chart-title">
                <Users size={16} />
                Estado del personal
              </h3>
              <div className="admin-stack" style={{ marginTop: 16 }}>
                <div className="status-block ok">
                  <p className="status-block-label">Activos</p>
                  <p className="status-block-value">
                    {activeCount}{' '}
                    <span className="status-block-sub">
                      de {employees.length}
                    </span>
                  </p>
                </div>
                <div className="status-block wine">
                  <p className="status-block-label">Inactivos</p>
                  <p className="status-block-value">{inactiveCount}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('employees')}
                className="btn btn-outline btn-sm"
                style={{ marginTop: 14, width: '100%' }}
              >
                Gestionar personal
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>

        <div className="feed-card">
          <div className="chart-head">
            <h3 className="chart-title">
              <Camera size={16} />
              Feed en tiempo real
            </h3>
            <span className="chip chip-wine chip-live">
              <Radio size={11} />
              En vivo
            </span>
          </div>

          <ul className="feed-list">
            {latestRecords.length === 0 && (
              <li className="empty-state">
                Aún no hay marcajes registrados. Registra asistencia desde el
                Módulo Kiosco.
              </li>
            )}
            {latestRecords.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  onClick={() => setSelectedRecord(record)}
                  className="feed-item"
                >
                  <AttendanceEvidenceImage
                    record={record}
                    alt={`Fotografía de evidencia de ${record.employeeName}`}
                    className="feed-photo"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="feed-name">{record.employeeName}</p>
                    <p className="feed-meta">
                      <span
                        className="event-badge"
                        style={{ backgroundColor: EVENT_COLORS[record.eventType] }}
                      >
                        {EVENT_TYPE_LABELS[record.eventType] ?? record.eventType}
                      </span>
                      <span className="feed-time">
                        {record.date} {record.time}
                      </span>
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="btn btn-primary btn-sm"
            style={{ marginTop: 14, width: '100%' }}
          >
            Ver auditoría completa
            <ArrowRight size={13} />
          </button>
        </div>
      </div>

      <PhotoLightboxModal
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
      />
    </div>
  );
}
