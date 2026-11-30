import { describe, expect, it } from 'vitest';
import {
  buildKioskEnrollmentUrl,
  buildReturnUrlWithResult,
  parseEnrollmentRequest,
  readEnrollmentResult,
  resolveReturnUrl,
} from './facialEnrollment';

const KIOSK = 'http://localhost:5174/';
const ADMIN = 'http://localhost:5173/?tab=employees';
const FALLBACK = 'http://localhost:5173/';

describe('buildKioskEnrollmentUrl', () => {
  it('adds the explicit enrollment parameters, encoding the return URL', () => {
    const url = new URL(buildKioskEnrollmentUrl(KIOSK, '00123', ADMIN));
    expect(url.origin + url.pathname).toBe('http://localhost:5174/');
    expect(url.searchParams.get('modo')).toBe('registro-facial');
    expect(url.searchParams.get('empleado')).toBe('00123');
    expect(url.searchParams.get('returnUrl')).toBe(ADMIN);
  });
});

describe('resolveReturnUrl', () => {
  const base = { currentUrl: 'http://192.168.1.20:5174/?modo=registro-facial', fallbackUrl: FALLBACK };

  it('accepts local hosts, the kiosk host and configured origins', () => {
    expect(resolveReturnUrl(ADMIN, base)).toBe(ADMIN);
    expect(resolveReturnUrl('http://127.0.0.1:4173/', base)).toBe('http://127.0.0.1:4173/');
    expect(resolveReturnUrl('http://192.168.1.20:5173/', base)).toBe('http://192.168.1.20:5173/');
    expect(
      resolveReturnUrl('https://admin.aifa.example/panel', {
        ...base,
        allowedOrigins: ['https://admin.aifa.example'],
      }),
    ).toBe('https://admin.aifa.example/panel');
  });

  it('falls back for external origins, dangerous schemes, relative or missing URLs', () => {
    for (const raw of [
      'https://evil.example/phish',
      'javascript:alert(1)',
      'data:text/html,hola',
      '//evil.example/',
      '/panel',
      'http://user:pass@localhost:5173/',
      '',
      null,
    ]) {
      expect(resolveReturnUrl(raw, base)).toBe(FALLBACK);
    }
  });
});

describe('parseEnrollmentRequest', () => {
  const options = { fallbackReturnUrl: FALLBACK };

  it('returns null for the normal attendance kiosk', () => {
    expect(parseEnrollmentRequest('http://localhost:5174/', options)).toBeNull();
    expect(parseEnrollmentRequest('http://localhost:5174/?empleado=123', options)).toBeNull();
  });

  it('reads the employee number and a validated return URL', () => {
    const url = buildKioskEnrollmentUrl(KIOSK, '00123', ADMIN);
    expect(parseEnrollmentRequest(url, options)).toEqual({ employeeNumber: '00123', returnUrl: ADMIN });
  });

  it('reports an invalid employee number while keeping a safe return URL', () => {
    const url = buildKioskEnrollmentUrl(KIOSK, 'EMP-1', 'https://evil.example/');
    expect(parseEnrollmentRequest(url, options)).toEqual({
      error: expect.stringContaining('únicamente dígitos'),
      returnUrl: FALLBACK,
    });
  });
});

describe('enrollment result round trip', () => {
  it('appends the result for the admin and removes it after reading', () => {
    const back = buildReturnUrlWithResult(ADMIN, {
      outcome: 'completado',
      employeeNumber: '00123',
      captures: 3,
    });
    const { result, cleanUrl } = readEnrollmentResult(back);
    expect(result).toEqual({ outcome: 'completado', employeeNumber: '00123', captures: 3 });
    expect(cleanUrl).toBe(ADMIN);
  });

  it('ignores malformed results', () => {
    expect(readEnrollmentResult('http://localhost:5173/?registroFacial=hack&empleado=1').result).toBeNull();
    expect(readEnrollmentResult('http://localhost:5173/?registroFacial=completado&empleado=x').result).toBeNull();
    expect(
      readEnrollmentResult('http://localhost:5173/?registroFacial=cancelado&empleado=7&capturas=99').result,
    ).toEqual({ outcome: 'cancelado', employeeNumber: '7', captures: 3 });
  });
});
