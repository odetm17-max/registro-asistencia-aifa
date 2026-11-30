import { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  FileDown,
  CheckCircle2,
  FilterX,
  Loader2,
  PencilLine,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  EVENT_TYPE_LABELS,
  punctualityLabel,
  type AttendanceFilter,
  type AttendanceRecord,
  type EventType,
} from '../../types';
import { EVENT_SEQUENCE } from '../../services/mockStorageService';
import {
  ATTENDANCE_PAGE_LIMIT,
  apiCorrectAttendance,
  apiDeleteAttendance,
  apiDownloadAttendanceExport,
  apiGetAreas,
  apiGetAttendancePage,
  apiGetSedes,
  type AttendancePage,
} from '../../services/apiClient';
import { PhotoLightboxModal } from './PhotoLightboxModal';
import { downloadBlob, formatDateEs } from '../../utils/exportUtils';
import { useServerClock } from '../../hooks/useServerClock';
import { AttendanceEvidenceImage } from './AttendanceEvidenceImage';
import { ReasonPromptModal } from './ReasonPromptModal';
import { openNativePicker } from '../../utils/nativePicker';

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

const SEARCH_DEBOUNCE_MS = 300;

/** Texto del periodo que exporta Express con los filtros actuales. */
function exportPeriodLabel(filters: AttendanceFilter, currentMonth: string): string {
  if (filters.dateExact) return `día ${formatDateEs(filters.dateExact)}`;
  if (filters.dateFrom || filters.dateTo) {
    const from = filters.dateFrom || filters.dateTo || '';
    const to = filters.dateTo || filters.dateFrom || '';
    return `del ${formatDateEs(from)} al ${formatDateEs(to)} (máx. 31 días)`;
  }
  const [y, m] = (filters.month || currentMonth).split('-');
  return filters.month ? `mes ${m}/${y}` : `mes en curso (${m}/${y})`;
}

export function AttendanceReports() {
  const clock = useServerClock();
  const [filters, setFilters] = useState<AttendanceFilter>(EMPTY_FILTER);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AttendancePage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [sedes, setSedes] = useState<string[]>([]);
  const [areas, setAreas] = useState<string[]>([]);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);
  // Corrección / eliminación auditada (requiere motivo)
  const [action, setAction] = useState<{
    kind: 'correct' | 'delete';
    record: AttendanceRecord;
  } | null>(null);
  const [correctedType, setCorrectedType] = useState<EventType | ''>('');
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Filtros de Sede/Área desde los catálogos reales (no desde el caché de empleados).
  useEffect(() => {
    let cancelled = false;
    Promise.all([apiGetSedes(), apiGetAreas()])
      .then(([sedeList, areaList]) => {
        if (cancelled) return;
        setSedes(sedeList.map((s) => s.nombre));
        setAreas(areaList.map((a) => a.nombre));
      })
      .catch(() => {
        // Sin catálogos los selects quedan en "Todas"; la tabla sigue funcionando.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // La búsqueda libre se consulta 300 ms después de dejar de escribir.
  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedSearch(filters.searchQuery?.trim() ?? ''),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [filters.searchQuery]);

  const {
    dateExact,
    dateFrom,
    dateTo,
    month,
    sede: sedeFilter,
    area: areaFilter,
    eventType,
  } = filters;
  const queryFilters = useMemo<AttendanceFilter>(
    () => ({
      dateExact,
      dateFrom,
      dateTo,
      month,
      sede: sedeFilter,
      area: areaFilter,
      eventType,
      searchQuery: debouncedSearch,
    }),
    [dateExact, dateFrom, dateTo, month, sedeFilter, areaFilter, eventType, debouncedSearch],
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiGetAttendancePage(queryFilters, page, ATTENDANCE_PAGE_LIMIT)
      .then((data) => {
        if (cancelled) return;
        setResult(data);
        // Si la página quedó fuera de rango (p. ej. tras borrar registros), ir a la última.
        if (data.total > 0 && page > data.totalPages) setPage(data.totalPages);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setResult(null);
        setError(err instanceof Error ? err.message : 'No se pudieron consultar las asistencias.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryFilters, page, reloadKey]);

  const records = useMemo(() => result?.data ?? [], [result]);
  const total = result?.total ?? 0;
  const totalPages = result?.totalPages ?? 1;

  const pageStats = useMemo(() => {
    const uniqueEmployees = new Set(records.map((r) => r.employeeNumber)).size;
    const entradas = records.filter((r) => r.eventType === 'ENTRADA').length;
    const salidas = records.filter((r) => r.eventType === 'SALIDA').length;
    return { uniqueEmployees, entradas, salidas };
  }, [records]);

  const hasActiveFilters =
    !!filters.dateExact ||
    !!filters.dateFrom ||
    !!filters.dateTo ||
    !!filters.month ||
    (filters.sede && filters.sede !== 'TODAS') ||
    (filters.area && filters.area !== 'TODAS') ||
    (filters.eventType && filters.eventType !== 'TODOS') ||
    !!filters.searchQuery?.trim();

  const hasDateFilter =
    !!filters.dateExact || !!filters.dateFrom || !!filters.dateTo || !!filters.month;

  const updateFilter = (patch: Partial<AttendanceFilter>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
    setPage(1);
  };

  const handleExport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const { blob, filename } = await apiDownloadAttendanceExport(queryFilters);
      downloadBlob(blob, filename);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'No se pudo exportar el reporte.');
    } finally {
      setExporting(false);
    }
  };

  const periodLabel = exportPeriodLabel(filters, clock.dateStr.slice(0, 7));

  const openAction = (kind: 'correct' | 'delete', record: AttendanceRecord) => {
    setActionMessage(null);
    setCorrectedType('');
    setAction({ kind, record });
  };

  const confirmAction = async (motivo: string): Promise<string | null> => {
    if (!action) return null;
    const { kind, record } = action;
    try {
      if (kind === 'correct') {
        if (!correctedType) return 'Seleccione el tipo de evento correcto.';
        await apiCorrectAttendance(record.id, correctedType, motivo);
        setActionMessage(
          `Marcaje de ${record.employeeName} (${formatDateEs(record.date)} ${record.time}) corregido de ${
            EVENT_TYPE_LABELS[record.eventType]
          } a ${EVENT_TYPE_LABELS[correctedType]}.`,
        );
      } else {
        await apiDeleteAttendance(record.id, motivo);
        setActionMessage(
          `Marcaje ${EVENT_TYPE_LABELS[record.eventType]} de ${record.employeeName} (${formatDateEs(
            record.date,
          )} ${record.time}) eliminado junto con su evidencia.`,
        );
      }
      setAction(null);
      setReloadKey((k) => k + 1);
      return null;
    } catch (err) {
      // Mensaje real de Express (p. ej. "dejaría secuencia inválida")
      return err instanceof Error ? err.message : 'Express rechazó la operación.';
    }
  };

  return (
    <div className="admin-stack">
      <div className="report-summary">
        <div className="summary-item summary-item--primary">
          <p className="summary-label">Marcajes encontrados</p>
          <p className="summary-value">{loading && !result ? '…' : total}</p>
        </div>
        <div className="summary-item">
          <p className="summary-label">Empleados (esta página)</p>
          <p className="summary-value">{pageStats.uniqueEmployees}</p>
        </div>
        <div className="summary-item">
          <p className="summary-label">Entradas (esta página)</p>
          <p className="summary-value">{pageStats.entradas}</p>
        </div>
        <div className="summary-item">
          <p className="summary-label">Salidas (esta página)</p>
          <p className="summary-value">{pageStats.salidas}</p>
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
              onClick={() => {
                setFilters(EMPTY_FILTER);
                setPage(1);
              }}
              disabled={!hasActiveFilters}
              className="btn btn-ghost btn-sm"
            >
              <FilterX size={12} />
              Limpiar filtros
            </button>
          </div>
        </div>

        <div className="filter-grid">
          <div className="filter-field filter-field--picker" onClick={openNativePicker}>
            <label htmlFor="filter-date-exact">Fecha exacta</label>
            <input
              id="filter-date-exact"
              type="date"
              value={filters.dateExact ?? ''}
              onChange={(e) => updateFilter({ dateExact: e.target.value })}
              className="filter-input filter-input--picker"
            />
          </div>
          <div className="filter-field filter-field--picker" onClick={openNativePicker}>
            <label htmlFor="filter-date-from">Desde</label>
            <input
              id="filter-date-from"
              type="date"
              value={filters.dateFrom ?? ''}
              onChange={(e) => updateFilter({ dateFrom: e.target.value })}
              className="filter-input filter-input--picker"
            />
          </div>
          <div className="filter-field filter-field--picker" onClick={openNativePicker}>
            <label htmlFor="filter-date-to">Hasta</label>
            <input
              id="filter-date-to"
              type="date"
              value={filters.dateTo ?? ''}
              onChange={(e) => updateFilter({ dateTo: e.target.value })}
              className="filter-input filter-input--picker"
            />
          </div>
          <div className="filter-field filter-field--picker" onClick={openNativePicker}>
            <label htmlFor="filter-month">Mes</label>
            <input
              id="filter-month"
              type="month"
              value={filters.month ?? ''}
              onChange={(e) => updateFilter({ month: e.target.value })}
              className="filter-input filter-input--picker"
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
                  {EVENT_TYPE_LABELS[event]}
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
          {loading ? (
            <>
              <Loader2 size={14} className="animate-spin" /> Consultando el servidor…
            </>
          ) : (
            <>
              {total} marcajes encontrados
              {hasActiveFilters ? ' (con filtros aplicados)' : ' · sin filtros se muestran los de hoy'}
            </>
          )}
        </p>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExport()}
          className="btn btn-primary btn-md"
          title={`Exporta desde el servidor: ${periodLabel}`}
        >
          {exporting ? <Loader2 size={15} className="animate-spin" /> : <FileDown size={15} />}
          {exporting ? 'Generando Excel…' : 'Exportar Reporte (Hojas por Día)'}
        </button>
      </div>
      <p className="table-meta">
        Excel generado por el servidor · periodo: {periodLabel}
        {!hasDateFilter && hasActiveFilters && ' (la tabla muestra todas las fechas)'}
      </p>
      {exportError && (
        <div className="alert-banner" role="alert">
          {exportError}
        </div>
      )}
      {actionMessage && (
        <div className="admin-flash ok animate-fade-in" role="status">
          <CheckCircle2 size={16} />
          {actionMessage} El motivo quedó registrado en la bitácora de auditoría.
        </div>
      )}
      {error && (
        <div className="alert-banner" role="alert">
          {error}{' '}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setReloadKey((k) => k + 1)}
          >
            Reintentar
          </button>
        </div>
      )}

      <div className="table-wrap">
        <div className="table-scroll scrollbar-thin">
          <table style={{ minWidth: 1140 }}>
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
                <th className="th-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {!loading && !error && records.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-cell">
                    No hay marcajes que coincidan con los filtros seleccionados.
                    Registra asistencia desde el Módulo Kiosco.
                  </td>
                </tr>
              )}
              {records.map((record) => {
                return (
                  <tr key={record.id}>
                    <td className="cell-mono">{formatDateEs(record.date)}</td>
                    <td className="cell-strong">
                      <span className="cell-mono cell-time">
                        {record.time}
                      </span>
                    </td>
                    <td>
                      <span className="mono-chip">{record.employeeNumber}</span>
                    </td>
                    <td className="cell-strong">{record.employeeName}</td>
                    <td style={{ fontSize: 12 }}>
                      {`${record.sede || '—'} · ${record.area || '—'}`}
                    </td>
                    <td>
                      <span className={`event-badge ${EVENT_BADGE_CLASS[record.eventType]}`}>
                        {EVENT_TYPE_LABELS[record.eventType] ?? record.eventType}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`punct-badge ${
                          record.punctualityStatus === 'RETARDO'
                            ? 'punct-late'
                            : record.punctualityStatus === 'A_TIEMPO'
                              ? 'punct-ontime'
                              : 'punct-neutral'
                        }`}
                      >
                        {punctualityLabel(
                          record.punctualityStatus,
                          record.lateMinutes,
                          record.earlyLeaveMinutes,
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
                    <td>
                      <div className="cell-actions">
                        <button
                          type="button"
                          onClick={() => openAction('correct', record)}
                          aria-label={`Corregir el tipo del marcaje ${record.id}`}
                          title="Corregir tipo"
                          className="icon-btn"
                        >
                          <PencilLine size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => openAction('delete', record)}
                          aria-label={`Eliminar el marcaje ${record.id}`}
                          title="Eliminar marcaje"
                          className="icon-btn icon-btn-danger"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div
        className="report-actions"
        style={{ justifyContent: 'center', gap: 12 }}
        aria-label="Paginación de marcajes"
      >
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={loading || page <= 1}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
        >
          <ChevronLeft size={14} />
          Anterior
        </button>
        <span className="report-count">
          Página {Math.min(page, totalPages)} de {totalPages} · {ATTENDANCE_PAGE_LIMIT} por página
        </span>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={loading || page >= totalPages}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
        >
          Siguiente
          <ChevronRight size={14} />
        </button>
      </div>

      {action && (
        <ReasonPromptModal
          danger={action.kind === 'delete'}
          title={action.kind === 'correct' ? 'Corregir tipo de marcaje' : 'Eliminar marcaje'}
          description={
            <>
              <strong>{action.record.employeeName}</strong> · No. {action.record.employeeNumber}
              <br />
              {formatDateEs(action.record.date)} {action.record.time} ·{' '}
              {EVENT_TYPE_LABELS[action.record.eventType]}
              <br />
              {action.kind === 'correct'
                ? 'La corrección no puede dejar la secuencia del día incompleta o desordenada.'
                : 'Solo se puede eliminar desde el último evento del día. También se borra la fotografía de evidencia.'}
            </>
          }
          confirmLabel={action.kind === 'correct' ? 'Guardar corrección' : 'Eliminar marcaje'}
          extraValid={action.kind === 'delete' || !!correctedType}
          onCancel={() => setAction(null)}
          onConfirm={confirmAction}
        >
          {action.kind === 'correct' && (
            <div>
              <label
                htmlFor="correct-event-type"
                className="mb-2 block text-sm font-bold uppercase tracking-wide text-slate-500"
              >
                Tipo correcto
              </label>
              <select
                id="correct-event-type"
                value={correctedType}
                onChange={(e) => setCorrectedType(e.target.value as EventType | '')}
                className="filter-input"
              >
                <option value="">Seleccione…</option>
                {EVENT_SEQUENCE.filter((event) => event !== action.record.eventType).map((event) => (
                  <option key={event} value={event}>
                    {EVENT_TYPE_LABELS[event]}
                  </option>
                ))}
              </select>
            </div>
          )}
        </ReasonPromptModal>
      )}

      <PhotoLightboxModal
        record={selectedRecord}
        onClose={() => setSelectedRecord(null)}
      />
    </div>
  );
}
