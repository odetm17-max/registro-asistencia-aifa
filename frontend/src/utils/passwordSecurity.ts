export interface PasswordChecks {
  hasUpper: boolean;
  hasLower: boolean;
  hasDigit: boolean;
  hasSpecial: boolean;
  hasMinLength: boolean;
}

export interface PasswordValidation {
  isValid: boolean;
  checks: PasswordChecks;
}

export const validatePasswordSecurity = (password: string): PasswordValidation => {
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSpecial = /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password);
  const hasMinLength = password.length >= 8;

  return {
    isValid: hasUpper && hasLower && hasDigit && hasSpecial && hasMinLength,
    checks: { hasUpper, hasLower, hasDigit, hasSpecial, hasMinLength },
  };
};
