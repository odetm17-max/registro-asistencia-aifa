// Utilidades de formato y descarga. El Excel de asistencias lo genera Express
// (GET /api/asistencias/exportar); el exportador XML del navegador se retiró.

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatDateEs(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  return `${pad(d)}/${pad(m)}/${y}`;
}

/** Guarda en el equipo un archivo recibido del servidor (p. ej. el .xlsx de Express). */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Se libera después del click para no cancelar la descarga en algunos navegadores.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
