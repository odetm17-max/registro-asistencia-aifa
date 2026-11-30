import { describe, expect, it } from 'vitest';
import { REASON_MESSAGE, normalizeReason, validateReason } from './reasonValidation';

describe('validateReason (misma regla que Express)', () => {
  it('accepts 5 to 255 characters after normalizing whitespace', () => {
    expect(validateReason('Marcaje duplicado')).toBeNull();
    expect(validateReason('x'.repeat(255))).toBeNull();
    expect(normalizeReason('  Doble \n  toque ')).toBe('Doble toque');
  });

  it('rejects empty, too short or too long reasons', () => {
    for (const reason of ['', '   ', 'abc', '  a  b ', 'x'.repeat(256), undefined, null]) {
      expect(validateReason(reason)).toBe(REASON_MESSAGE);
    }
  });
});
