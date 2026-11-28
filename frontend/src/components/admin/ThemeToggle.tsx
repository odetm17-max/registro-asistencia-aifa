import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../hooks/useTheme';

interface ThemeToggleProps {
  className?: string;
}

/** Interruptor animado de tema claro / oscuro. */
export function ThemeToggle({ className = '' }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
      title={isDark ? 'Tema claro' : 'Tema oscuro'}
      onClick={toggleTheme}
      className={`theme-toggle ${isDark ? 'is-dark' : ''} ${className}`}
    >
      <span className="theme-toggle-track" aria-hidden="true">
        <Sun size={13} className="theme-toggle-icon theme-toggle-sun" />
        <Moon size={13} className="theme-toggle-icon theme-toggle-moon" />
        <span className="theme-toggle-thumb">
          <Sun size={12} className="theme-toggle-thumb-icon sun" />
          <Moon size={12} className="theme-toggle-thumb-icon moon" />
        </span>
      </span>
    </button>
  );
}
