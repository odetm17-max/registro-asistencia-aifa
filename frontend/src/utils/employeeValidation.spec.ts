import { describe, expect, it } from 'vitest';
import {
  EMPLOYEE_NUMBER_MESSAGE,
  FULL_NAME_MESSAGE,
  validateEmployeeNumber,
  validateFullName,
} from './employeeValidation';

describe('validateEmployeeNumber (misma regla que Express y FastAPI)', () => {
  it('accepts digits only, keeping leading zeros', () => {
    expect(validateEmployeeNumber('00123')).toBeNull();
    expect(validateEmployeeNumber('9'.repeat(50))).toBeNull();
  });

  it('rejects letters, separators and more than 50 digits', () => {
    expect(validateEmployeeNumber('EMP-01')).toBe(EMPLOYEE_NUMBER_MESSAGE);
    expect(validateEmployeeNumber('12.5')).toBe(EMPLOYEE_NUMBER_MESSAGE);
    expect(validateEmployeeNumber('1'.repeat(51))).toBe(EMPLOYEE_NUMBER_MESSAGE);
    expect(validateEmployeeNumber('')).toBe('El número de empleado es requerido.');
  });
});

describe('validateFullName (misma regla que Express y FastAPI)', () => {
  it('accepts accents, ñ, dots, hyphens and apostrophes', () => {
    for (const name of ['María José Núñez', "O'Connor", 'Ana-Lucía Pérez', 'Ma. Fernanda López', 'D’Angelo']) {
      expect(validateFullName(name)).toBeNull();
    }
  });

  it('rejects digits, symbols, punctuation-only and control characters', () => {
    for (const name of ['Juan 2', 'Ana@Pérez', 'Juan_Pérez', '...', '-', 'a'.repeat(201)]) {
      expect(validateFullName(name)).toBe(FULL_NAME_MESSAGE);
    }
    expect(validateFullName('Juan\tPérez')).toBe('El nombre contiene caracteres de control no permitidos.');
    expect(validateFullName('  ')).toBe('El nombre completo es requerido.');
  });
});
