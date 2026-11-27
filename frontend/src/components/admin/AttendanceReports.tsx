import { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  FileDown,
  FilterX,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { AttendanceFilter, AttendanceRecord, EventType } from '../../types';
import {
  EVENT_SEQUENCE,
  getAreas,
  getAttendanceRecords,
  getEmployees,
  getSedes,
  syncAttendanceRecordsFromBackend,
  syncEmployeesFromBackend,
} from '../../services/mockStorageService';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { exportAttendanceToExcel, formatDateEs } from '../../utils/exportUtils';
import { useServerClock } from '../../hooks/useServerClock';
import { AttendanceEvidenceImage } from './AttendanceEvidenceImage';

const EVENT_BADGE_CLASS: Record<EventType, string> = {
  ENTRADA: 'event-entrada',
  SALIDA_A_COMER: 'event-comida',
  REGRESO_DE_COMIDA: 'event-regreso',
  SALIDA: 'event-salida',
};

const EMPTY_FILTER: AttendanceFilter = {
  dateExact: '',
  dateFrom: '',
  dateTo: '',
  month: '',
  sede: 'TODAS',
  area: 'TODAS',
  eventType: 'TODOS',
  searchQuery: '',
};

function punctualityLabel(status: string, lateMinutes: number): string {
  if (status === 'RETARDO') return `Retardo (+${lateMinutes} min)`;
  if (status === 'A TIEMPO') return 'A tiempo';
  return 'En horario';
}

export function AttendanceReports() {
  const clock = useServerClock();
  const [filters, setFilters] = useState<AttendanceFilter>(EMPTY_FILTER);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  const [syncVersion, setSyncVersion] = useState(0);

  useEffect(() => {
    void syncEmployeesFromBackend();
    void syncAttendanceRecordsFromBackend(filters).then(() => {
      setSyncVersion((v) => v + 1);
    });
  }, [filters]);

  const employeesByNumber = useMemo(() => {
    const map = new Map<string, { sede: string; area: string }>();
    for (const employee of getEmployees()) {
      map.set(employee.employeeNumber, { sede: employee.sede, area: employee.area });
    }
    return map;
  }, [filters, syncVersion]);

  const records = useMemo(() => {
    const active: AttendanceFilter = {};
    if (filters.dateExact) active.dateExact = filters.dateExact;
    if (filters.dateFrom) active.dateFrom = filters.dateFrom;
    if (filters.dateTo) active.dateTo = filters.dateTo;
    if (filters.month) active.month = filters.month;
    if (filters.sede && filters.sede !== 'TODAS') active.sede = filters.sede;
    if (filters.area && filters.area !== 'TODAS') active.area = filters.area;
    if (filters.eventType && filters.eventType !== 'TODOS')
      active.eventType = filters.eventType;
    if (filters.searchQuery?.trim()) active.searchQuery = filters.searchQuery;
    return getAttendanceRecords(active);
  }, [filters, syncVersion]);

  const stats = useMemo(() => {
    const uniqueEmployees = new Set(records.map((r) => r.employeeNumber)).size;
    const entradas = records.filter((r) => r.eventType === 'ENTRADA').length;
    const salidas = records.filter((r) => r.eventType === 'SALIDA').length;
    return { uniqueEmployees, entradas, salidas };
  }, [records]);

  const sedes = useMemo(() => getSedes(), []);
  const areas = useMemo(() => getAreas(), []);

  const hasActiveFilters =
    !!filters.dateExact ||
    !!filters.dateFrom ||
    !!filters.dateTo ||
    !!filters.month ||
    (filters.sede && filters.sede !== 'TODAS') ||
    (filters.area && filters.area !== 'TODAS') ||
    (filters.eventType && filters.eventType !== 'TODOS') ||
    !!filters.searchQuery?.trim();

  const updateFilter = (patch: Partial<AttendanceFilter>) =>
    setFilters((prev) => ({ ...prev, ...patch }));

  return (
    <div className="admin-stack">
      <div className="report-summary">
        <div className="summary-item summary-item--primary">
          <p className="summary-label">Marcajes encontrados</p>
          <p className="summary-value">{records.length}</p>
        </div>
        <div className="summary-item">
          <p className="summary-label">Empleados implicados</p>
          <p className="summary-value">{stats.uniqueEmployees}</p>
        </div>
        <div className="summary-item">
          <p className="summary-label">Entradas</p>
          <p className="summary-value">{stats.entradas}</p>
        </div>
        <div className="summary-item">
          <p className="summary-label">Salidas</p>
          <p className="summary-value">{stats.salidas}</p>
        </div>
      </div>

      <div className="report-filters">
        <div className="report-filters-head">
          <h3 className="chart-title">
            <SlidersHorizontal size={15} />
            Filtros de auditoría
          </h3>
          <div className="report-filters-actions">
            <button
              type="button"
              onClick={() => updateFilter({ dateExact: clock.dateStr })}
              className="btn btn-ghost btn-sm"
            >
              Solo hoy
            </button>
            <button
              type="button"
              onClick={() => setFilters(EMPTY_FILTER)}
              disabled={!hasActiveFilters}
              className="btn btn-ghost btn-sm"
            >
              <FilterX size={12} />
              Limpiar filtros
            </button>
          </div>
        </div>

        <div className="filter-grid">
          <div className="filter-field">
            <label htmlFor="filter-date-exact">Fecha exacta</label>
            <input
              id="filter-date-exact"
              type="date"
              value={filters.dateExact ?? ''}
              onChange={(e) => updateFilter({ dateExact: e.target.value })}
              className="filter-input"
            />
          </div>
          <div className="filter-field">
            <label htmlFor="filter-date-from">Desde</label>
            <input
              id="filter-date-from"
              type="date"
              value={filters.dateFrom ?? ''}
              onChange={(e) => updateFilter({ dateFrom: e.target.value })}
              className="filter-input"
            />
          </div>
          <div className="filter-field">
            <label htmlFor="filter-date-to">Hasta</label>
            <input
              id="filter-date-to"
              type="date"
              value={filters.dateTo ?? ''}
              onChange={(e) => updateFilter({ dateTo: e.target.value })}
              className="filter-input"
            />
          </div>
          <div className="filter-field">
            <label htmlFor="filter-month">Mes</label>
            <input
              id="filter-month"
              type="month"
              value={filters.month ?? ''}
              onChange={(e) => updateFilter({ month: e.target.value })}
              className="filter-input"
            />
          </div>
          <div className="filter-field">
            <label htmlFor="filter-sede">Sede</label>
            <select
              id="filter-sede"
              value={filters.sede ?? 'TODAS'}
              onChange={(e) => updateFilter({ sede: e.target.value })}
              className="filter-input"
            >
              <option value="TODAS">Todas</option>
              {sedes.map((sede) => (
                <option key={sede} value={sede}>
                  {sede}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="filter-area">Área</label>
            <select
              id="filter-area"
              value={filters.area ?? 'TODAS'}
              onChange={(e) => updateFilter({ area: e.target.value })}
              className="filter-input"
            >
              <option value="TODAS">Todas</option>
              {areas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="filter-event">Tipo de evento</label>
            <select
              id="filter-event"
              value={filters.eventType ?? 'TODOS'}
              onChange={(e) =>
                updateFilter({ eventType: e.target.value as EventType | 'TODOS' })
              }
              className="filter-input"
            >
              <option value="TODOS">Todos</option>
              {EVENT_SEQUENCE.map((event) => (
                <option key={event} value={event}>
                  {event}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="filter-search">Búsqueda</label>
            <div style={{ position: 'relative' }}>
              <Search size={12} className="filter-input-icon" />
              <input
                id="filter-search"
                type="text"
                value={filters.searchQuery ?? ''}
                onChange={(e) => updateFilter({ searchQuery: e.target.value })}
                placeholder="Nombre o número"
                className="filter-input"
                style={{ paddingLeft: 30 }}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="report-actions">
        <p className="report-count">
          <CalendarRange size={15} />
          {records.length} marcajes encontrados
          {hasActiveFilters && ' (con filtros aplicados)'}
        </p>
        <button
          type="button"
          disabled={records.length === 0}
          onClick={() => exportAttendanceToExcel(records, getEmployees())}
          className="btn btn-primary btn-md"
        >
          <FileDown size={15} />
          Exportar Reporte (Hojas por Día)
        </button>
      </div>

      <div className="table-wrap">
        <div className="table-scroll scrollbar-thin">
          <table style={{ minWidth: 1040 }}>
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Hora</th>
                <th>No. Empleado</th>
                <th>Empleado</th>
                <th>Sede / Área</th>
                <th>Evento</th>
                <th>Estatus / Puntualidad</th>
                <th>Evidencia</th>
                <th>ID Asistencia</th>
              </tr>
            </thead>
            <tbody>
              {records.length === 0 && (
                <tr>
                    <td colSpan={9} className="empty-cell">
                    No hay marcajes que coincidan con los filtros seleccionados.
                    Registra asistencia desde el Módulo Kiosco.
                  </td>
                </tr>
              )}
              {records.map((record) => {
                const employee = employeesByNumber.get(record.employeeNumber);
                return (
                  <tr key={record.id}>
                    <td className="cell-mono">{formatDateEs(record.date)}</td>
                    <td className="cell-strong">
                      <span className="cell-mono" style={{ color: 'var(--ink)' }}>
                        {record.time}
                      </span>
                    </td>
                    <td>
                      <span className="mono-chip">{record.employeeNumber}</span>
                    </td>
                    <td className="cell-strong">{record.employeeName}</td>
                    <td style={{ fontSize: 12 }}>
                      {employee ? `${employee.sede} · ${employee.area}` : '—'}
                    </td>
                    <td>
                      <span className={`event-badge ${EVENT_BADGE_CLASS[record.eventType]}`}>
                        {record.eventType}
                      </span>
                    </td>
                    <td>
                      <span
                        className="inline-flex rounded-full px-2.5 py-1 text-xs font-bold"
                        style={
                          record.punctualityStatus === 'RETARDO'
                            ? { backgroundColor: '#FBEAEC', color: '#C82333' }
                            : record.punctualityStatus === 'A TIEMPO'
                              ? { backgroundColor: '#E6F6F0', color: '#0E9F6E' }
                              : { backgroundColor: '#EDF0F7', color: '#1C2A52' }
                        }
                      >
                        {punctualityLabel(
                          record.punctualityStatus,
                          record.lateMinutes,
                        )}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setSelectedRecord(record)}
                        className="thumb-btn"
                        aria-label={`Ver fotografía del marcaje ${record.id}`}
                      >
                        <AttendanceEvidenceImage
                          record={record}
                          alt={`Fotografía de evidencia de ${record.employeeName}`}
                        />
                      </button>
                    </td>
                    <td className="cell-mono">{record.id}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <PhotoLightboxModal
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
      />
    </div>
  );
}
