import { useEffect, useState } from 'react';

/** Zona horaria oficial del sistema (misma que el trigger de PostgreSQL y Express). */
export const APP_TIME_ZONE = 'America/Mexico_City';

export interface ServerClock {
  now: Date;
  /** Fecha de México en formato YYYY-MM-DD. */
  dateStr: string;
  /** Hora de México en formato HH:MM:SS (24 h). */
  timeStr: string;
  time12: string;
  full: string;
}

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: APP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const time12Formatter = new Intl.DateTimeFormat('es-MX', {
  timeZone: APP_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
});

const fullDateFormatter = new Intl.DateTimeFormat('es-MX', {
  timeZone: APP_TIME_ZONE,
  weekday: 'long',
  day: '2-digit',
  month: 'long',
  year: 'numeric',
});

/** Fecha y hora del reloj de pared de México para un instante dado. */
export function toServerClock(now: Date): ServerClock {
  const parts: Record<string, string> = {};
  for (const { type, value } of partsFormatter.formatToParts(now)) {
    if (type !== 'literal') parts[type] = value;
  }
  // Algunos motores devuelven "24" a medianoche incluso con hourCycle h23.
  const hour = parts.hour === '24' ? '00' : parts.hour;
  return {
    now,
    dateStr: `${parts.year}-${parts.month}-${parts.day}`,
    timeStr: `${hour}:${parts.minute}:${parts.second}`,
    time12: time12Formatter.format(now),
    full: fullDateFormatter.format(now),
  };
}

/** Diferencias menores se deben a la precisión de 1 s de la cabecera Date. */
const MIN_OFFSET_MS = 2000;

/**
 * Diferencia (ms) entre el reloj del servidor y el del navegador, a partir de la
 * cabecera HTTP `Date` y el instante de envío/recepción de la petición.
 * Devuelve 0 si la cabecera no es válida o la diferencia es despreciable.
 */
export function computeServerOffset(
  dateHeader: string | null,
  sentAt: number,
  receivedAt: number,
): number {
  if (!dateHeader) return 0;
  const serverMs = Date.parse(dateHeader);
  if (Number.isNaN(serverMs)) return 0;
  // La cabecera trunca a segundos: se suma medio segundo como estimación central.
  const offset = serverMs + 500 - (sentAt + receivedAt) / 2;
  return Math.abs(offset) < MIN_OFFSET_MS ? 0 : Math.round(offset);
}

let serverOffsetMs = 0;
let offsetRequest: Promise<void> | null = null;

function syncServerOffset(): Promise<void> {
  if (!offsetRequest) {
    offsetRequest = (async () => {
      try {
        const sentAt = Date.now();
        const response = await fetch('/api/health', { cache: 'no-store' });
        const receivedAt = Date.now();
        serverOffsetMs = computeServerOffset(
          response.headers.get('date'),
          sentAt,
          receivedAt,
        );
      } catch {
        // Sin servidor se usa el reloj local, pero siempre en zona de México.
        serverOffsetMs = 0;
      }
    })();
  }
  return offsetRequest;
}

function currentClock(): ServerClock {
  return toServerClock(new Date(Date.now() + serverOffsetMs));
}

export function useServerClock(): ServerClock {
  const [clock, setClock] = useState<ServerClock>(currentClock);

  useEffect(() => {
    let cancelled = false;
    void syncServerOffset().then(() => {
      if (!cancelled) setClock(currentClock());
    });
    const interval = window.setInterval(() => {
      setClock(currentClock());
    }, 1000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  return clock;
}
