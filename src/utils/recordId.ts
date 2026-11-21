export function createRecordId(dateStr: string, timeStr: string): string {
  return `ASIS-${dateStr.replace(/-/g, '')}-${timeStr.replace(/:/g, '')}`;
}
