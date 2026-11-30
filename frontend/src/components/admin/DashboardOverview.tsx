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
  type AdminTab,
  type AttendanceRecord,
} from '../../types';
import { EVENT_SEQUENCE } from '../../services/mockStorageService';
import {
  apiGetDashboardSummary,
  type DashboardSummary,
} from '../../services/apiClient';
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

/** Frecuencia de actualización del panel (el resumen se calcula en PostgreSQL). */
const REFRESH_MS = 15_000;

export function DashboardOverview({ onNavigate }: DashboardOverviewProps) {
  const clock = useServerClock();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      try {
        const data = await apiGetDashboardSummary();
        if (cancelled) return;
        setSummary(data);
        setError(null);
        setUpdatedAt(new Date());
      } catch (err) {
        if (cancelled) return;
        // Se conservan las últimas cifras válidas, pero se avisa que no están al día.
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo actualizar el resumen del panel.',
        );
      } finally {
        if (!cancelled) timer = window.setTimeout(load, REFRESH_MS);
      }
    };
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  const employeesTotal = summary?.empleados.total ?? 0;
  const activeCount = summary?.empleados.activos ?? 0;
  const inactiveCount = summary?.empleados.inactivos ?? 0;
  const todayCount = summary?.marcajes.total ?? 0;
  const hourly = useMemo(
    () => summary?.marcajes.porHora ?? new Map<number, number>(),
    [summary],
  );
  const distribution = useMemo(
    () =>
      EVENT_SEQUENCE.map((event) => ({
        event,
        count: summary?.marcajes.porTipo[event] ?? 0,
      })),
    [summary],
  );
  const latestRecords = summary?.ultimos ?? [];
  const lateCount = summary?.marcajes.porPuntualidad.RETARDO ?? 0;
  const lateMinutesTotal = summary?.marcajes.minutosRetardoTotal ?? 0;
  const earlyLeaveCount = summary?.marcajes.porPuntualidad.SALIDA_ANTICIPADA ?? 0;
  const summaryDate = summary?.fecha || clock.dateStr;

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
      {error && (
        <div className="alert-banner" role="alert" style={{ marginBottom: 16 }}>
          <AlertTriangle size={15} />
          {summary
            ? `No se pudo actualizar el panel (${error}). Se muestran las cifras de ${updatedAt?.toLocaleTimeString('es-MX') ?? 'la última consulta'}.`
            : `No se pudo cargar el panel: ${error}`}
        </div>
      )}
      <div className="kpi-row">
        <KPICards
          totalEmployees={employeesTotal}
          activeEmployees={activeCount}
          inactiveEmployees={inactiveCount}
          todayRecords={todayCount}
        />

        <div className="stat-grid">
          <div className="stat-card stat-card--wine">
            <div className="stat-card-top">
              <div>
                <p className="stat-label">Retardos</p>
                <p className="stat-value">{lateCount}</p>
                <p className="stat-foot">
                  {lateCount > 0
                    ? `${lateMinutesTotal} min acumulados hoy`
                    : 'Sin retardos registrados hoy'}
                  {earlyLeaveCount > 0 &&
                    ` · ${earlyLeaveCount} salida${earlyLeaveCount === 1 ? '' : 's'} anticipada${earlyLeaveCount === 1 ? '' : 's'}`}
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
              <span className="chip chip-navy">{formatDateEs(summaryDate)}</span>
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
                    <span className="donut-value">{todayCount}</span>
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
                      de {employeesTotal}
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
            <span
              className="chip chip-wine chip-live"
              title={
                updatedAt
                  ? `Actualizado a las ${updatedAt.toLocaleTimeString('es-MX')} · cada ${REFRESH_MS / 1000} s`
                  : 'Cargando…'
              }
            >
              <Radio size={11} />
              {error ? 'Sin conexión' : 'En vivo'}
            </span>
          </div>

          <ul className="feed-list">
            {latestRecords.length === 0 && (
              <li className="empty-state">
                {summary
                  ? 'Aún no hay marcajes registrados. Registra asistencia desde el Módulo Kiosco.'
                  : 'Cargando marcajes del servidor…'}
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
                        {formatDateEs(record.date)} {record.time}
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
