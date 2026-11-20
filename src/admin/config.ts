const configured = import.meta.env.VITE_KIOSK_URL;

export const KIOSK_URL =
  typeof configured === 'string' && configured.trim()
    ? configured.trim()
    : `${window.location.protocol}//${window.location.hostname}:5174/`;
