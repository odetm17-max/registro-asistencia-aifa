import { Eye, EyeOff } from 'lucide-react';

interface PasswordToggleButtonProps {
  visible: boolean;
  onToggle: () => void;
  /** Clases de posición; por defecto `field-toggle` (campos `.field`). */
  className?: string;
  size?: number;
}

/**
 * Botón de ojo para alternar `type="password"` ↔ `type="text"`. Es
 * `type="button"` para no enviar el formulario; el estado inicial lo define el
 * campo (siempre oculto).
 */
export function PasswordToggleButton({
  visible,
  onToggle,
  className = 'field-toggle',
  size = 18,
}: PasswordToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={className}
      aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
      aria-pressed={visible}
      title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
    >
      {visible ? <EyeOff size={size} /> : <Eye size={size} />}
    </button>
  );
}
