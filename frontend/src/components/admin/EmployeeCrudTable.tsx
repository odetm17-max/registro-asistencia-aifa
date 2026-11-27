import { PencilLine, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react';
import type { Employee } from '../../types';
import { formatDateEs } from '../../utils/exportUtils';

interface EmployeeCrudTableProps {
  employees: Employee[];
  onToggleStatus: (employeeNumber: string) => void;
  onEdit: (employee: Employee) => void;
  onDelete: (employee: Employee) => void;
}

export function EmployeeCrudTable({
  employees,
  onToggleStatus,
  onEdit,
  onDelete,
}: EmployeeCrudTableProps) {
  return (
    <div className="table-wrap">
      <div className="table-scroll scrollbar-thin">
        <table style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th>No. Empleado</th>
              <th>Nombre completo</th>
              <th>Sede</th>
              <th>Área</th>
              <th>Alta</th>
              <th>Estado</th>
              <th className="th-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {employees.length === 0 && (
              <tr>
                <td colSpan={7} className="empty-cell">
                  Sin resultados con los filtros actuales.
                </td>
              </tr>
            )}
            {employees.map((employee) => (
              <tr key={employee.id ?? employee.employeeNumber}>
                <td>
                  <span className="mono-chip">{employee.employeeNumber}</span>
                </td>
                <td className="cell-strong">{employee.fullName}</td>
                <td>{employee.sede || '—'}</td>
                <td>{employee.area || '—'}</td>
                <td className="cell-mono">
                  {employee.registeredAt
                    ? formatDateEs(employee.registeredAt.slice(0, 10))
                    : '—'}
                </td>
                <td>
                  <div className="status-cell">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={employee.status === 'ACTIVO'}
                      aria-label={`Cambiar estado de ${employee.fullName}`}
                      onClick={() => onToggleStatus(employee.employeeNumber)}
                      className={`status-toggle ${
                        employee.status === 'ACTIVO' ? 'on' : 'off'
                      }`}
                    >
                      <span className="status-toggle-knob" />
                    </button>
                    <span
                      className={`status-badge ${
                        employee.status === 'ACTIVO' ? 'active' : 'inactive'
                      }`}
                    >
                      {employee.status === 'ACTIVO' ? (
                        <ShieldCheck size={11} />
                      ) : (
                        <ShieldOff size={11} />
                      )}
                      {employee.status}
                    </span>
                  </div>
                </td>
                <td>
                  <div className="cell-actions">
                    <button
                      type="button"
                      onClick={() => onEdit(employee)}
                      aria-label={`Editar ${employee.fullName}`}
                      title="Editar"
                      className="icon-btn"
                    >
                      <PencilLine size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(employee)}
                      aria-label={`Eliminar ${employee.fullName}`}
                      title="Eliminar"
                      className="icon-btn icon-btn-danger"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
