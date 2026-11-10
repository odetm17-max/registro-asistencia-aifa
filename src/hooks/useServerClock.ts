import { useEffect, useState } from 'react';

export interface ServerClock {
  now: Date;
  dateStr: string;
  timeStr: string;
  time12: string;
  full: string;
}

function toServerClock(now: Date): ServerClock {
  const dateStr = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 8);
  const time12 = now.toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
  const full = now.toLocaleDateString('es-MX', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
  return { now, dateStr, timeStr, time12, full };
}

export function useServerClock(): ServerClock {
  const [clock, setClock] = useState<ServerClock>(() => toServerClock(new Date()));

  useEffect(() => {
    const interval = window.setInterval(() => {
      setClock(toServerClock(new Date()));
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  return clock;
}
