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
    <ul className="space-y-2.5">
      {ITEMS.map((item) => {
        const passed = checks[item.key];
        return (
          <li
            key={item.key}
            className={`flex items-center gap-2.5 text-sm font-semibold ${
              passed ? 'text-emerald-600' : 'text-slate-500'
            }`}
          >
            <span
              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                passed ? 'bg-[#10B981]' : 'bg-[#BD2537]'
              }`}
            >
              {passed ? (
                <Check size={13} className="text-white" />
              ) : (
                <X size={13} className="text-white" />
              )}
            </span>
            {item.label}
          </li>
        );
      })}
    </ul>
  );
}
