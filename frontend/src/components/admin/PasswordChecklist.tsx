import { Check, X } from 'lucide-react';
import type { PasswordChecks } from '../../utils/passwordSecurity';

interface PasswordChecklistProps {
  checks: PasswordChecks;
}

const ITEMS: Array<{ key: keyof PasswordChecks; label: string }> = [
  { key: 'hasMinLength', label: 'Mínimo 8 caracteres' },
  { key: 'hasUpper', label: 'Una letra mayúscula (A-Z)' },
  { key: 'hasLower', label: 'Una letra minúscula (a-z)' },
  { key: 'hasDigit', label: 'Un número (0-9)' },
  { key: 'hasSpecial', label: 'Un carácter especial (!@#$%^&*)' },
];

export function PasswordChecklist({ checks }: PasswordChecklistProps) {
  return (
    <ul className="pw-checklist">
      {ITEMS.map((item) => {
        const passed = checks[item.key];
        return (
          <li
            key={item.key}
            className={`pw-check ${passed ? 'is-pass' : ''}`}
          >
            {/* Ambos íconos se montan y se cruzan con una transición suave */}
            <span className="pw-check-icon" aria-hidden="true">
              <X size={12} strokeWidth={3} className="pw-x" />
              <Check size={12} strokeWidth={3} className="pw-ok" />
            </span>
            <span className="sr-only">{passed ? 'Cumple: ' : 'Pendiente: '}</span>
            {item.label}
          </li>
        );
      })}
    </ul>
  );
}
