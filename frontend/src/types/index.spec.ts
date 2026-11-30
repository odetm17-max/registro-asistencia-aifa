import { describe, expect, it } from 'vitest';
import { normalizePunctualityStatus, punctualityLabel } from './index';

describe('punctualityLabel', () => {
  it('shows the real late minutes calculated by Express', () => {
    expect(punctualityLabel('RETARDO', 12)).toBe('Retardo (+12 min)');
  });

  it('does not invent minutes for historic records without them', () => {
    expect(punctualityLabel('RETARDO', undefined)).toBe('Retardo (minutos no disponibles)');
    expect(punctualityLabel('RETARDO', Number.NaN)).toBe('Retardo (minutos no disponibles)');
  });

  it('shows early-leave minutes only for SALIDA_ANTICIPADA', () => {
    expect(punctualityLabel('SALIDA_ANTICIPADA', undefined, 15)).toBe('Salida anticipada (−15 min)');
    expect(punctualityLabel('SALIDA_ANTICIPADA')).toBe('Salida anticipada');
    expect(punctualityLabel('A_TIEMPO', 5, 5)).toBe('A tiempo');
  });

  it('normalizes legacy UI values to the PostgreSQL enum', () => {
    expect(normalizePunctualityStatus('A TIEMPO')).toBe('A_TIEMPO');
    expect(normalizePunctualityStatus('EN HORARIO')).toBe('NO_APLICA');
    expect(punctualityLabel('desconocido')).toBe('No aplica');
  });
});
