import {
  EVENT_TYPE_LABELS,
  LATE_MINUTES_UNAVAILABLE,
  lateMinutesOrNull,
  punctualityLabel,
  type AttendanceRecord,
  type Employee,
} from '../types';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateEs(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${pad(d)}/${pad(m)}/${y}`;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface SpreadsheetCell {
  value: string | number;
  style?: string;
  mergeAcross?: number;
}

type CellInput = string | number | SpreadsheetCell;

function isSpreadsheetCell(input: CellInput): input is SpreadsheetCell {
  return typeof input === 'object';
}

function worksheetCell(input: CellInput, fallbackStyle = 'Default'): string {
  const cell: SpreadsheetCell = isSpreadsheetCell(input)
    ? input
    : { value: input };
  const style = cell.style ?? fallbackStyle;
  const merge = cell.mergeAcross ? ` ss:MergeAcross="${cell.mergeAcross}"` : '';
  const type = typeof cell.value === 'number' ? 'Number' : 'String';
  return `<Cell ss:StyleID="${style}"${merge}><Data ss:Type="${type}">${xmlEscape(
    String(cell.value),
  )}</Data></Cell>`;
}

function worksheetRow(cells: CellInput[], fallbackStyle?: string): string {
  return `<Row>${cells
    .map((cell) => worksheetCell(cell, fallbackStyle))
    .join('')}</Row>`;
}

function punctualityStyle(status: string): string {
  if (status === 'RETARDO') return 'StatusLate';
  if (status === 'A_TIEMPO') return 'StatusOk';
  return 'StatusNeutral';
}

const GRID_BORDERS = `
    <Borders>
      <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D7DEEA"/>
      <Border ss:Position="Left" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D7DEEA"/>
      <Border ss:Position="Right" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D7DEEA"/>
      <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#D7DEEA"/>
    </Borders>`;

const WORKBOOK_STYLES = `
<Styles>
  <Style ss:ID="Default" ss:Name="Normal">
    <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
    <Alignment ss:Vertical="Center" ss:WrapText="1"/>
  </Style>
  <Style ss:ID="Title">
    <Font ss:FontName="Manrope" ss:Size="17" ss:Bold="1" ss:Color="#1C2A52"/>
    <Interior ss:Color="#EDF0F7" ss:Pattern="Solid"/>
    <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Subtitle">
    <Font ss:FontName="DM Sans" ss:Size="11" ss:Color="#5C677F"/>
    <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Schedule">
    <Font ss:FontName="DM Sans" ss:Size="11" ss:Bold="1" ss:Color="#C82333"/>
    <Interior ss:Color="#FBEAEC" ss:Pattern="Solid"/>
    <Alignment ss:Vertical="Center"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="Section">
    <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#1C2A52"/>
    <Interior ss:Color="#EDF0F7" ss:Pattern="Solid"/>
    <Alignment ss:Vertical="Center"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="Header">
    <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
    <Interior ss:Color="#1C2A52" ss:Pattern="Solid"/>
    <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="RowOdd">
    <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1C2438"/>
    <Interior ss:Color="#FFFFFF" ss:Pattern="Solid"/>
    <Alignment ss:Vertical="Center" ss:WrapText="1"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="RowEven">
    <Font ss:FontName="Calibri" ss:Size="10" ss:Color="#1C2438"/>
    <Interior ss:Color="#F8FAFC" ss:Pattern="Solid"/>
    <Alignment ss:Vertical="Center" ss:WrapText="1"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="StatusOk">
    <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0E9F6E"/>
    <Interior ss:Color="#E6F6F0" ss:Pattern="Solid"/>
    <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="StatusLate">
    <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#C82333"/>
    <Interior ss:Color="#FBEAEC" ss:Pattern="Solid"/>
    <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="StatusNeutral">
    <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#1C2A52"/>
    <Interior ss:Color="#EDF0F7" ss:Pattern="Solid"/>
    <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="Evidence">
    <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#0E9F6E"/>
    <Interior ss:Color="#E6F6F0" ss:Pattern="Solid"/>
    <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    ${GRID_BORDERS}
  </Style>
  <Style ss:ID="Total">
    <Font ss:FontName="Calibri" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
    <Interior ss:Color="#1C2A52" ss:Pattern="Solid"/>
    <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
    ${GRID_BORDERS}
  </Style>
</Styles>`;

interface EmployeeSummary {
  number: string;
  name: string;
  sede: string;
  area: string;
  total: number;
  onTimeEntries: number;
  delays: number;
  lateMinutes: number;
  lateMinutesMissing: boolean;
}

function buildSummaryWorksheet(
  records: AttendanceRecord[],
  employees: Employee[],
): string {
  const employeesByNumber = new Map(
    employees.map((employee) => [employee.employeeNumber, employee]),
  );
  const summaries = new Map<string, EmployeeSummary>();

  for (const record of records) {
    const employee = employeesByNumber.get(record.employeeNumber);
    const existingSummary = summaries.get(record.employeeNumber);
    const summary: EmployeeSummary = existingSummary ?? {
      number: record.employeeNumber,
      name: employee?.fullName ?? record.employeeName,
      sede: employee?.sede || '—',
      area: employee?.area || '—',
      total: 0,
      onTimeEntries: 0,
      delays: 0,
      lateMinutes: 0,
      lateMinutesMissing: false,
    };
    summaries.set(record.employeeNumber, summary);
    summary.total += 1;
    if (
      record.eventType === 'ENTRADA' &&
      record.punctualityStatus === 'A_TIEMPO'
    ) {
      summary.onTimeEntries += 1;
    }
    if (record.punctualityStatus === 'RETARDO') {
      summary.delays += 1;
      const minutes = lateMinutesOrNull(record.lateMinutes);
      if (minutes === null) summary.lateMinutesMissing = true;
      else summary.lateMinutes += minutes;
    }
  }

  const rows = [...summaries.values()]
    .sort((a, b) => a.number.localeCompare(b.number))
    .map((summary, index) => {
      const rowStyle = index % 2 === 0 ? 'RowOdd' : 'RowEven';
      return worksheetRow([
        { value: summary.number, style: rowStyle },
        { value: summary.name, style: rowStyle },
        { value: summary.sede, style: rowStyle },
        { value: summary.area, style: rowStyle },
        { value: summary.total, style: rowStyle },
        { value: summary.onTimeEntries, style: rowStyle },
        {
          value: summary.delays,
          style: summary.delays > 0 ? 'StatusLate' : 'StatusOk',
        },
        {
          value: summary.lateMinutesMissing
            ? LATE_MINUTES_UNAVAILABLE
            : summary.lateMinutes,
          style: summary.lateMinutes > 0 ? 'StatusLate' : rowStyle,
        },
      ]);
    })
    .join('');

  const totals = [...summaries.values()].reduce(
    (acc, summary) => ({
      total: acc.total + summary.total,
      onTimeEntries: acc.onTimeEntries + summary.onTimeEntries,
      delays: acc.delays + summary.delays,
      lateMinutes: acc.lateMinutes + summary.lateMinutes,
      lateMinutesMissing: acc.lateMinutesMissing || summary.lateMinutesMissing,
    }),
    {
      total: 0,
      onTimeEntries: 0,
      delays: 0,
      lateMinutes: 0,
      lateMinutesMissing: false,
    },
  );

  return `
<Worksheet ss:Name="Resumen Quincenal">
  <Table>
    <Column ss:Width="260"/>
    <Column ss:Width="230"/>
    <Column ss:Width="150"/>
    <Column ss:Width="160"/>
    <Column ss:Width="120"/>
    <Column ss:Width="150"/>
    <Column ss:Width="100"/>
    <Column ss:Width="210"/>
    ${worksheetRow([
      {
        value:
          'CARGA-AEREA.COM · REPORTE QUINCENAL DE ASISTENCIA Y RETARDOS',
        style: 'Title',
        mergeAcross: 7,
      },
    ])}
    ${worksheetRow([
      {
        value: '09:00 - 18:00 | Comida 15:00 - 16:00 | Tolerancia 15 min',
        style: 'Schedule',
        mergeAcross: 7,
      },
    ])}
    ${worksheetRow([
      { value: 'Resumen por empleado', style: 'Section', mergeAcross: 7 },
    ])}
    ${worksheetRow([
      'No. Empleado',
      'Nombre',
      'Sede',
      'Área',
      'Total Marcajes',
      'Entradas a Tiempo',
      'Retardos',
      'Minutos Acumulados de Retardo',
    ].map((value) => ({ value, style: 'Header' })))}
    ${rows || worksheetRow([{ value: 'SIN REGISTROS', style: 'RowOdd', mergeAcross: 7 }])}
    ${worksheetRow([
      { value: 'TOTAL', style: 'Total' },
      { value: summaries.size, style: 'Total' },
      { value: '', style: 'Total' },
      { value: '', style: 'Total' },
      { value: totals.total, style: 'Total' },
      { value: totals.onTimeEntries, style: 'Total' },
      { value: totals.delays, style: 'Total' },
      {
        value: totals.lateMinutesMissing
          ? LATE_MINUTES_UNAVAILABLE
          : totals.lateMinutes,
        style: 'Total',
      },
    ])}
  </Table>
</Worksheet>`;
}

function buildDayWorksheet(
  dayKey: string,
  records: AttendanceRecord[],
  employees: Employee[],
): string {
  const employeesByNumber = new Map(
    employees.map((employee) => [employee.employeeNumber, employee]),
  );
  const onTime = records.filter(
    (record) => record.punctualityStatus === 'A_TIEMPO',
  ).length;
  const delays = records.filter(
    (record) => record.punctualityStatus === 'RETARDO',
  ).length;
  const delayMinutes = records
    .filter((record) => record.punctualityStatus === 'RETARDO')
    .map((record) => lateMinutesOrNull(record.lateMinutes));
  const lateMinutes = delayMinutes.reduce<number>((total, minutes) => {
    if (minutes === null) return total;
    return total + minutes;
  }, 0);
  const lateMinutesMissing = delayMinutes.some((minutes) => minutes === null);

  const rows = records
    .map((record, index) => {
      const employee = employeesByNumber.get(record.employeeNumber);
      const rowStyle = index % 2 === 0 ? 'RowOdd' : 'RowEven';
      return worksheetRow([
        { value: record.employeeNumber, style: rowStyle },
        { value: record.employeeName, style: rowStyle },
        { value: employee?.sede || '—', style: rowStyle },
        { value: employee?.area || '—', style: rowStyle },
        {
          value: EVENT_TYPE_LABELS[record.eventType] ?? record.eventType,
          style: rowStyle,
        },
        { value: formatDateEs(record.date), style: rowStyle },
        { value: record.time, style: rowStyle },
        {
          value: punctualityLabel(
            record.punctualityStatus,
            record.lateMinutes,
          ),
          style: punctualityStyle(record.punctualityStatus),
        },
        { value: 'Capturada', style: 'Evidence' },
        { value: record.id, style: rowStyle },
      ]);
    })
    .join('');

  return `
<Worksheet ss:Name="${xmlEscape(dayKey)}">
  <Table>
    <Column ss:Width="110"/>
    <Column ss:Width="220"/>
    <Column ss:Width="150"/>
    <Column ss:Width="160"/>
    <Column ss:Width="170"/>
    <Column ss:Width="120"/>
    <Column ss:Width="100"/>
    <Column ss:Width="170"/>
    <Column ss:Width="150"/>
    <Column ss:Width="200"/>
    ${worksheetRow([
      'No. EMPLEADO',
      'NOMBRE',
      'SEDE',
      'ÁREA',
      'EVENTO',
      'FECHA SERVIDOR',
      'HORA SERVIDOR',
      'ESTATUS / PUNTUALIDAD',
      'EVIDENCIA FOTOGRÁFICA',
      'ID ASISTENCIA',
    ].map((value) => ({ value, style: 'Header' })))}
    ${rows || worksheetRow([{ value: 'SIN MARCAJES', style: 'RowOdd', mergeAcross: 9 }])}
    ${worksheetRow([
      { value: 'TOTAL DEL DÍA', style: 'Total' },
      { value: records.length, style: 'Total' },
      { value: 'A tiempo', style: 'Total' },
      { value: onTime, style: 'Total' },
      { value: 'Retardos', style: 'Total' },
      { value: delays, style: 'Total' },
      { value: 'Min. retardo', style: 'Total' },
      {
        value: lateMinutesMissing ? LATE_MINUTES_UNAVAILABLE : lateMinutes,
        style: 'Total',
      },
      { value: 'Capturada', style: 'Total' },
      { value: '', style: 'Total' },
    ])}
  </Table>
</Worksheet>`;
}

export function exportAttendanceToExcel(
  records: AttendanceRecord[],
  employees: Employee[] = [],
  filename = 'reporte-asistencia-carga-aerea',
): void {
  const byDay = new Map<string, AttendanceRecord[]>();
  for (const record of [...records].sort((a, b) => a.timestamp - b.timestamp)) {
    const bucket = byDay.get(record.date) ?? [];
    bucket.push(record);
    byDay.set(record.date, bucket);
  }

  const summaryWorksheet = buildSummaryWorksheet(records, employees);
  const dayWorksheets = [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, dayRecords]) => {
      const [year, month, dayNumber] = day.split('-');
      return buildDayWorksheet(
        `${dayNumber}-${month}-${year}`,
        dayRecords,
        employees,
      );
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook
  xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  ${WORKBOOK_STYLES}
  ${summaryWorksheet}
  ${dayWorksheets}
</Workbook>`;

  const blob = new Blob([xml], {
    type: 'application/vnd.ms-excel;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename}.xls`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function generateDemoPhoto(label: string, subtitle: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const gradient = ctx.createLinearGradient(0, 0, 0, 300);
  gradient.addColorStop(0, '#1C2A52');
  gradient.addColorStop(1, '#0D1428');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 400, 300);

  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  for (let x = 0; x < 400; x += 25) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 300);
    ctx.stroke();
  }

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 26px "Manrope", sans-serif';
  ctx.fillText(label.slice(0, 18), 24, 150);
  ctx.fillStyle = '#A7C4B5';
  ctx.font = '15px "DM Sans", sans-serif';
  ctx.fillText(subtitle.slice(0, 42), 24, 180);
  ctx.fillStyle = '#C82333';
  ctx.fillRect(24, 196, 120, 4);

  return canvas.toDataURL('image/jpeg', 0.85);
}
