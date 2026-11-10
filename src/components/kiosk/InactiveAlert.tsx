import { AlertTriangle, Phone, UserX } from 'lucide-react';

interface InactiveAlertProps {
  employeeName: string;
  employeeNumber: string;
  onContactAdmin: () => void;
}

export function InactiveAlert({
  employeeName,
  employeeNumber,
  onContactAdmin,
}: InactiveAlertProps) {
  return (
    <div className="inactive-card animate-scale-in">
      <div className="inactive-row">
        <div className="inactive-icon">
          <UserX size={28} />
        </div>
        <div className="inactive-body">
          <p className="inactive-kicker">
            Registro bloqueado · Empleado {employeeNumber}
          </p>
          <h3 className="inactive-name">{employeeName}</h3>
          <div className="alert-banner">
            <AlertTriangle size={18} className="shrink-0" />
            El empleado se encuentra inactivo y no puede registrar asistencia.
          </div>
          <button
            type="button"
            onClick={onContactAdmin}
            className="btn btn-outline-wine btn-lg inactive-btn"
          >
            <Phone size={20} />
            Contactar al administrador para activar empleado
          </button>
        </div>
        <span className="chip chip-wine inactive-chip">Inactivo</span>
      </div>
    </div>
  );
}
