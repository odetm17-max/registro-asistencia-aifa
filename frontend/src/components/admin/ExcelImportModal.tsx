import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  FileUp,
  RotateCcw,
  UploadCloud,
  X,
} from 'lucide-react';
import type { Employee } from '../../types';
import { validateEmployeeNumber, validateFullName } from '../../utils/employeeValidation';

interface ExcelImportModalProps {
  open: boolean;
  existingEmployees: Employee[];
  onClose: () => void;
  onImport: (rows: Partial<Employee>[]) => void;
}

const DEMO_ROWS: Partial<Employee>[] = [
  { employeeNumber: '10001', fullName: 'María Fernanda López', sede: 'Terminal A', area: 'Seguridad' },
  { employeeNumber: '10002', fullName: 'Carlos Hernández Ruiz', sede: 'Terminal A', area: 'Operaciones' },
  { employeeNumber: '10003', fullName: 'Ana Sofía Márquez', sede: 'Terminal B', area: 'Mantenimiento' },
  { employeeNumber: '10004', fullName: 'Jorge Alberto Ramírez', sede: 'Sede Central', area: 'Administración' },
  { employeeNumber: '10005', fullName: 'Lucía Castañeda Vega', sede: 'Terminal B', area: 'Atención al cliente' },
  { employeeNumber: '12345', fullName: 'Empleado de Prueba Actualizado', sede: 'Sede Central', area: 'Área de Prueba' },
];

function parseCsvText(text: string): Partial<Employee>[] {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const delimiters = [',', ';', '\t'];
  const headerLine = lines[0];
  const delimiter = delimiters.find((d) => headerLine.includes(d)) ?? ',';
  const columns = headerLine
    .toLowerCase()
    .split(delimiter)
    .map((c) => c.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));

  const indexFor = (...keywords: string[]) =>
    columns.findIndex((col) => keywords.some((k) => col.includes(k)));

  const numIdx = indexFor('numero', 'no.', 'empleado', 'id');
  const nameIdx = indexFor('nombre', 'name');
  const sedeIdx = indexFor('sede');
  const areaIdx = indexFor('area');

  return lines.slice(1).map((line) => {
    const cells = line.split(delimiter).map((c) => c.trim());
    return {
      employeeNumber: numIdx >= 0 ? cells[numIdx] : undefined,
      fullName: nameIdx >= 0 ? cells[nameIdx] : undefined,
      sede: sedeIdx >= 0 ? cells[sedeIdx] : undefined,
      area: areaIdx >= 0 ? cells[areaIdx] : undefined,
    } satisfies Partial<Employee>;
  });
}

export function ExcelImportModal({
  open,
  existingEmployees,
  onClose,
  onImport,
}: ExcelImportModalProps) {
  const [rows, setRows] = useState<Partial<Employee>[]>([]);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setRows([]);
      setFileName(null);
      setSourceLabel('');
    }
  }, [open]);

  if (!open) return null;

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setFileName(file.name);
    if (/\.(csv|txt)$/i.test(file.name)) {
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = parseCsvText(String(reader.result ?? ''));
        setRows(parsed);
        setSourceLabel('CSV procesado');
      };
      reader.readAsText(file);
    } else {
      setRows(DEMO_ROWS);
      setSourceLabel('Libro Excel .xlsx (simulación de extracción)');
    }
  };

  const existingNumbers = new Set(existingEmployees.map((e) => e.employeeNumber));
  // Mismas reglas que Express: las filas inválidas no se envían (el servidor las rechazaría).
  const rowsWithNumber = rows.filter((r) => !!r.employeeNumber);
  const validRows = rowsWithNumber.filter(
    (r) => !validateEmployeeNumber(r.employeeNumber) && !validateFullName(r.fullName),
  );
  const invalidCount = rowsWithNumber.length - validRows.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="animate-scale-in flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-cargo-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-100 p-6">
          <div>
            <h3 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900">
              <FileSpreadsheet size={18} className="text-cargo-navy" />
              Importar personal desde Excel
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Alta y actualización masiva · RN-01.3: los números existentes se
              actualizan sin borrar asistencias.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 scrollbar-thin">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
              isDragging
                ? 'border-cargo-navy bg-cargo-green-soft'
                : 'border-slate-300 bg-slate-50 hover:border-cargo-navy/60'
            }`}
          >
            <UploadCloud size={36} className="text-cargo-navy" />
            <p className="mt-3 text-sm font-bold text-slate-900">
              Arrastra aquí tu archivo .xlsx o .csv
            </p>
            <p className="mt-1 text-xs text-slate-500">
              o haz clic para seleccionarlo · columnas: número, nombre, sede, área
            </p>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              className="hidden"
              onChange={(e) => handleFiles(e.target.files)}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setRows(DEMO_ROWS);
                setFileName('demo-personal-carga-aerea.xlsx');
                setSourceLabel('Datos de demostración (simulador)');
              }}
              className="flex items-center gap-2 rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-bold text-slate-600 transition hover:border-cargo-navy hover:text-cargo-navy"
            >
              <FileUp size={13} />
              Usar libro de demostración
            </button>
            {fileName && (
              <span className="rounded-full bg-slate-100 px-3 py-1.5 font-mono text-[11px] text-slate-500">
                {sourceLabel} · {fileName}
              </span>
            )}
          </div>

          {rows.length > 0 && (
            <div className="mt-5">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                Vista previa ({validRows.length} filas válidas)
              </p>
              {invalidCount > 0 && (
                <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-700">
                  Se omitirán {invalidCount} fila(s): el número debe ser solo dígitos y el nombre
                  solo letras, espacios, puntos, guiones y apóstrofes.
                </p>
              )}
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 scrollbar-thin">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-3 py-2">No.</th>
                      <th className="px-3 py-2">Nombre</th>
                      <th className="px-3 py-2">Sede</th>
                      <th className="px-3 py-2">Área</th>
                      <th className="px-3 py-2">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validRows.map((row, index) => {
                      const exists = existingNumbers.has(row.employeeNumber ?? '');
                      return (
                        <tr key={`${row.employeeNumber}-${index}`}>
                          <td className="px-3 py-2 font-mono font-bold text-slate-900">
                            {row.employeeNumber}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{row.fullName}</td>
                          <td className="px-3 py-2 text-slate-600">{row.sede}</td>
                          <td className="px-3 py-2 text-slate-600">{row.area}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-extrabold uppercase ${
                                exists
                                  ? 'bg-amber-100 text-amber-700'
                                  : 'bg-emerald-100 text-emerald-700'
                              }`}
                            >
                              <CheckCircle2 size={10} />
                              {exists ? 'Actualización' : 'Alta'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 p-6">
          <button
            type="button"
            onClick={() => {
              setRows([]);
              setFileName(null);
              setSourceLabel('');
            }}
            className="flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
          >
            <RotateCcw size={14} />
            Limpiar
          </button>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={validRows.length === 0}
              onClick={() => onImport(validRows)}
              className="flex items-center gap-2 rounded-lg bg-cargo-navy px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-cargo-navy-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <UploadCloud size={15} />
              Importar {validRows.length} empleados
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
