import { IdCard, Search } from 'lucide-react';
import type { FormEvent } from 'react';

interface EmployeeSearchProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
}

export function EmployeeSearch({ value, onChange, onSubmit }: EmployeeSearchProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  const handleChange = (raw: string) => {
    onChange(raw.replace(/\D/g, ''));
  };

  return (
    <form onSubmit={handleSubmit} className="kiosk-search">
      <label htmlFor="employee-number" className="kiosk-search-label">
        <IdCard size={22} />
        Número de empleado
      </label>
      <div className="kiosk-search-row">
        <div className="large-input-wrap">
          <Search size={22} className="large-input-icon" />
          <input
            id="employee-number"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={value}
            onChange={(e) => handleChange(e.target.value)}
            placeholder="Ingresa tu número de empleado"
            className="large-input"
          />
        </div>
        <button type="submit" className="btn btn-primary btn-lg kiosk-search-btn">
          <Search size={20} />
          Buscar empleado
        </button>
      </div>
    </form>
  );
}
