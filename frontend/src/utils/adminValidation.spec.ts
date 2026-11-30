import { describe, expect, it } from 'vitest';
import {
  ADMIN_EMAIL_MESSAGE,
  isCorporateAdminEmail,
  normalizeAdminEmail,
  validateAdminEmail,
  validateLoginIdentifier,
} from './adminValidation';

describe('validateAdminEmail (misma regla que Express)', () => {
  it('accepts only @carga-aerea.com, case-insensitive and trimmed', () => {
    expect(validateAdminEmail('  Jonathan@Carga-Aerea.COM ')).toBeNull();
    expect(normalizeAdminEmail('  Jonathan@Carga-Aerea.COM ')).toBe('jonathan@carga-aerea.com');
  });

  it('rejects other domains, subdomains and look-alike domains', () => {
    for (const email of [
      'jonathan@gmail.com',
      'admin@mail.carga-aerea.com',
      'admin@carga-aerea.com.mx',
      'admin@cargaaerea.com',
      'admin@evil-carga-aerea.com',
    ]) {
      expect(validateAdminEmail(email)).toBe(ADMIN_EMAIL_MESSAGE);
    }
    expect(validateAdminEmail('ad min@carga-aerea.com')).toBe('Correo electrónico no válido.');
    expect(validateAdminEmail('')).toBe('Correo electrónico no válido.');
    expect(isCorporateAdminEmail('jonathan@gmail.com')).toBe(false);
    expect(isCorporateAdminEmail(null)).toBe(false);
  });
});

describe('validateLoginIdentifier', () => {
  it('accepts a username or a corporate email', () => {
    expect(validateLoginIdentifier('admin')).toBeNull();
    expect(validateLoginIdentifier('Admin@Carga-Aerea.com')).toBeNull();
  });

  it('rejects empty input and non-corporate emails before calling the server', () => {
    expect(validateLoginIdentifier('   ')).toBe('Ingrese su usuario o correo.');
    expect(validateLoginIdentifier('jonathan@gmail.com')).toBe(ADMIN_EMAIL_MESSAGE);
  });
});
