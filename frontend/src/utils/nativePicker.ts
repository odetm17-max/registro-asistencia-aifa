const PICKER_SELECTOR = 'input[type="date"], input[type="month"], input[type="time"], input[type="datetime-local"]';

/**
 * Abre el calendario / selector de mes nativo al hacer clic en cualquier parte
 * de un campo de fecha (contenedor, etiqueta o input).
 *
 * Usar en el `onClick` del contenedor: el clic del input y el que el navegador
 * reenvía desde su `<label>` llegan por propagación. `showPicker()` puede no
 * existir (navegadores antiguos) o lanzar si no hay gesto de usuario o el campo
 * está deshabilitado; en esos casos se ignora y el campo sigue funcionando.
 * Devuelve true si se pidió abrir el selector.
 */
export function openNativePicker(event: {
  target: EventTarget | null;
  currentTarget: EventTarget | null;
}): boolean {
  // El clic sobre la etiqueta se reenvía al input como un segundo clic: se atiende ese.
  const target = event.target as { tagName?: string } | null;
  if (target?.tagName === 'LABEL') return false;

  const container = event.currentTarget as ParentNode | null;
  const input = container?.querySelector?.<HTMLInputElement>(PICKER_SELECTOR);
  if (!input || input.disabled || input.readOnly || typeof input.showPicker !== 'function') {
    return false;
  }
  try {
    input.showPicker();
    return true;
  } catch {
    // Sin gesto de usuario, iframe de otro origen o selector ya abierto
    return false;
  }
}
