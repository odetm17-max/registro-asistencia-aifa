import { describe, expect, it } from 'vitest';
import { computeServerOffset, toServerClock } from './useServerClock';

describe('toServerClock (America/Mexico_City)', () => {
  it('keeps the Mexican day after 18:00 local time, when UTC already changed day', () => {
    const clock = toServerClock(new Date('2026-11-30T01:30:00Z'));
    expect(clock.dateStr).toBe('2026-11-29');
    expect(clock.timeStr).toBe('19:30:00');
  });

  it('switches day exactly at Mexican midnight (06:00 UTC)', () => {
    expect(toServerClock(new Date('2026-11-30T05:59:59Z'))).toMatchObject({
      dateStr: '2026-11-29',
      timeStr: '23:59:59',
    });
    expect(toServerClock(new Date('2026-11-30T06:00:00Z'))).toMatchObject({
      dateStr: '2026-11-30',
      timeStr: '00:00:00',
    });
  });

  it('does not apply daylight saving time (abolished in Mexico since 2022)', () => {
    expect(toServerClock(new Date('2026-07-15T15:05:09Z'))).toMatchObject({
      dateStr: '2026-07-15',
      timeStr: '09:05:09',
    });
  });

  it('formats the display strings in the Mexican zone', () => {
    const clock = toServerClock(new Date('2026-11-30T01:30:00Z'));
    expect(clock.full.toLowerCase()).toContain('29');
    expect(clock.full.toLowerCase()).toContain('noviembre');
    expect(clock.time12).toMatch(/07:30:00/);
  });
});

describe('computeServerOffset', () => {
  it('returns the server clock difference using the request midpoint', () => {
    const sentAt = Date.parse('2026-11-30T12:00:00.000Z');
    const receivedAt = sentAt + 200;
    // El servidor va 1 minuto adelantado respecto al navegador.
    const header = new Date(sentAt + 60_000).toUTCString();
    expect(computeServerOffset(header, sentAt, receivedAt)).toBe(60_000 + 500 - 100);
  });

  it('ignores differences explained by the 1-second header precision', () => {
    const sentAt = Date.parse('2026-11-30T12:00:00.000Z');
    const header = new Date(sentAt).toUTCString();
    expect(computeServerOffset(header, sentAt, sentAt + 100)).toBe(0);
  });

  it('returns 0 when the header is missing or invalid', () => {
    expect(computeServerOffset(null, 0, 0)).toBe(0);
    expect(computeServerOffset('no es una fecha', 0, 0)).toBe(0);
  });
});
