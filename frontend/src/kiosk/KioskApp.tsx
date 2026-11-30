import { useMemo } from 'react';
import { KioskPage } from '../components/kiosk/KioskPage';
import { FacialEnrollmentPage } from '../components/kiosk/FacialEnrollmentPage';
import { parseEnrollmentRequest } from '../utils/facialEnrollment';
import { ADMIN_URL, ALLOWED_RETURN_ORIGINS } from './config';

export function KioskApp() {
  // ?modo=registro-facial&empleado=<numero>&returnUrl=<admin> → registro biométrico.
  // Sin ese modo, la terminal de asistencia funciona exactamente igual que antes.
  const enrollment = useMemo(
    () =>
      parseEnrollmentRequest(window.location.href, {
        allowedOrigins: ALLOWED_RETURN_ORIGINS,
        fallbackReturnUrl: ADMIN_URL,
      }),
    [],
  );

  return (
    <div className="kiosk-shell">
      <div className="kiosk-device">
        {enrollment ? (
          <FacialEnrollmentPage
            employeeNumber={'employeeNumber' in enrollment ? enrollment.employeeNumber : null}
            requestError={'error' in enrollment ? enrollment.error : null}
            returnUrl={enrollment.returnUrl}
          />
        ) : (
          <KioskPage />
        )}
      </div>
    </div>
  );
}
