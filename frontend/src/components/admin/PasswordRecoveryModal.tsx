import { useEffect } from 'react';
import { KeyRound, ShieldCheck, UserCog, X } from 'lucide-react';

interface PasswordRecoveryModalProps {
  onClose: () => void;
}

/**
 * Recuperación de acceso. El sistema no tiene servidor de correo, así que no se
 * generan claves en el navegador: un SUPERADMIN restablece la contraseña desde
 * Configuración y el sistema obliga a cambiarla en el siguiente inicio de sesión.
 */
export function PasswordRecoveryModal({ onClose }: PasswordRecoveryModalProps) {
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const steps = [
    {
      icon: UserCog,
      text: 'Solicite al SUPERADMIN que restablezca su contraseña desde Configuración → Administradores.',
    },
    {
      icon: KeyRound,
      text: 'Recibirá en persona una contraseña temporal (se muestra una sola vez y no se envía por correo).',
    },
    {
      icon: ShieldCheck,
      text: 'Inicie sesión con ella: el sistema le pedirá definir una contraseña nueva antes de continuar.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="recovery-title"
        className="animate-scale-in w-full max-w-md rounded-2xl border border-slate-200 bg-cargo-card p-8 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <h2
              id="recovery-title"
              className="font-display text-xl font-extrabold text-[#1D2659] md:text-2xl"
            >
              ¿Olvidaste tu contraseña?
            </h2>
            <p className="mt-1.5 text-sm font-medium text-slate-600 md:text-base">
              Por seguridad, el restablecimiento lo realiza un SUPERADMIN.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
            aria-label="Cerrar"
          >
            <X size={20} />
          </button>
        </div>

        <ol className="mt-6 space-y-3">
          {steps.map(({ icon: Icon, text }, index) => (
            <li key={text} className="flex items-start gap-3 rounded-xl bg-slate-50 p-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1D2659] text-white">
                <Icon size={16} />
              </span>
              <p className="text-sm font-medium text-slate-700">
                <span className="font-bold">{index + 1}. </span>
                {text}
              </p>
            </li>
          ))}
        </ol>

        <button
          type="button"
          onClick={onClose}
          className="mt-6 flex h-12 w-full items-center justify-center rounded-xl bg-[#1D2659] px-8 text-base font-bold text-white shadow-lg transition hover:bg-[#141A40] active:scale-[0.98]"
        >
          Entendido
        </button>
      </div>
    </div>
  );
}
