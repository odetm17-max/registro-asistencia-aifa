import { CheckCircle2, PartyPopper, RotateCcw } from 'lucide-react';

interface ShiftCompletedViewProps {
  employeeName: string;
  onRestart: () => void;
}

export function ShiftCompletedView({
  employeeName,
  onRestart,
}: ShiftCompletedViewProps) {
  return (
    <div className="success-card animate-scale-in">
      <div className="success-icon">
        <PartyPopper size={40} />
      </div>
      <h2 className="success-title">¡Jornada completada!</h2>
      <p className="success-text">
        <strong>{employeeName}</strong> registró los 4 eventos del día. El
        empleado no podrá registrar otro evento hoy.
      </p>
      <div className="success-events">
        <CheckCircle2 size={18} />
        ENTRADA · SALIDA A COMIDA · REGRESO DE COMIDA · SALIDA
      </div>
      <button
        type="button"
        onClick={onRestart}
        className="btn btn-ok btn-lg success-btn"
      >
        <RotateCcw size={20} />
        Registrar otro empleado
      </button>
    </div>
  );
}
