import type { AttendanceRecord } from '../types';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateEs(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${pad(d)}/${pad(m)}/${y}`;
}

export function createRecordId(dateStr: string, timeStr: string): string {
  return `ASIS-${dateStr.replace(/-/g, '')}-${timeStr.replace(/:/g, '')}`;
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function worksheetCell(value: string | number, styleId = 'Default'): string {
  const type = typeof value === 'number' ? 'Number' : 'String';
  return `<Cell ss:StyleID="${styleId}"><Data ss:Type="${type}">${xmlEscape(
    String(value),
  )}</Data></Cell>`;
}

function worksheetRow(cells: Array<string | number>, styleId?: string): string {
  return `<Row>${cells
    .map((c) => worksheetCell(c, styleId))
    .join('')}</Row>`;
}

const WORKBOOK_STYLES = `
<Styles>
  <Style ss:ID="Default" ss:Name="Normal">
    <Font ss:FontName="Calibri" ss:Size="11" ss:Color="#1F2937"/>
    <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="Header">
    <Font ss:FontName="Calibri" ss:Size="11" ss:Bold="1" ss:Color="#FFFFFF"/>
    <Interior ss:Color="#1D2659" ss:Pattern="Solid"/>
    <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
    <Borders>
      <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#141A40"/>
    </Borders>
  </Style>
</Styles>`;

function buildDayWorksheet(
  dayKey: string,
  records: AttendanceRecord[],
): string {
  const rows = records
    .map((r) =>
      worksheetRow([
        r.employeeNumber,
        r.employeeName,
        r.eventType,
        formatDateEs(r.date),
        r.time,
        r.id,
      ]),
    )
    .join('');

  const totalRow = worksheetRow(
    [`TOTAL DE MARCAJES: ${records.length}`],
    'Default',
  );

  return `
<Worksheet ss:Name="${xmlEscape(dayKey)}">
  <Table>
    <Column ss:Width="110"/>
    <Column ss:Width="220"/>
    <Column ss:Width="170"/>
    <Column ss:Width="110"/>
    <Column ss:Width="100"/>
    <Column ss:Width="190"/>
    ${worksheetRow(
      [
        'No. EMPLEADO',
        'NOMBRE',
        'EVENTO',
        'FECHA SERVIDOR',
        'HORA SERVIDOR',
        'ID ASISTENCIA',
      ],
      'Header',
    )}
    ${rows}
    ${totalRow}
  </Table>
</Worksheet>`;
}

export function exportAttendanceToExcel(
  records: AttendanceRecord[],
  filename = 'reporte-asistencia-carga-aerea',
): void {
  const byDay = new Map<string, AttendanceRecord[]>();
  for (const record of [...records].sort((a, b) => a.timestamp - b.timestamp)) {
    const bucket = byDay.get(record.date) ?? [];
    bucket.push(record);
    byDay.set(record.date, bucket);
  }

  const worksheets = [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, dayRecords]) => buildDayWorksheet(day, dayRecords))
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook
  xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  ${WORKBOOK_STYLES}
  ${worksheets}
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
  gradient.addColorStop(0, '#1D2659');
  gradient.addColorStop(1, '#0F172A');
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
  ctx.font = 'bold 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(label.slice(0, 18), 24, 150);
  ctx.fillStyle = '#A7C4B5';
  ctx.font = '15px "Inter", sans-serif';
  ctx.fillText(subtitle.slice(0, 42), 24, 180);
  ctx.fillStyle = '#BD2537';
  ctx.fillRect(24, 196, 120, 4);

  return canvas.toDataURL('image/jpeg', 0.85);
}
