import { KioskPage } from '../components/kiosk/KioskPage';
import { FacialEnrollmentPage } from '../components/kiosk/FacialEnrollmentPage';
import { parseEnrollmentRequest, stripEnrollmentToken } from '../utils/facialEnrollment';
import { ADMIN_URL, ALLOWED_RETURN_ORIGINS } from './config';

/**
 * ?modo=registro-facial&empleado=<numero>&returnUrl=<admin>#token=<autorización>
 * → registro biométrico autorizado por un administrador. Sin ese modo, la
 * terminal de asistencia funciona igual que siempre.
 *
 * Se resuelve UNA vez al cargar el módulo (no en el render: StrictMode lo
 * ejecutaría dos veces) y el token se borra de inmediato de la barra de
 * direcciones y del historial; a partir de aquí solo vive en memoria.
 */
const ENROLLMENT = parseEnrollmentRequest(window.location.href, {
  allowedOrigins: ALLOWED_RETURN_ORIGINS,
  fallbackReturnUrl: ADMIN_URL,
});
if (window.location.hash) {
  window.history.replaceState(null, '', stripEnrollmentToken(window.location.href));
}

export function KioskApp() {
  const enrollment = ENROLLMENT;
  return (
    <div className="kiosk-shell">
      <div className="kiosk-device">
        {enrollment ? (
          <FacialEnrollmentPage
            employeeNumber={'employeeNumber' in enrollment ? enrollment.employeeNumber : null}
            token={'token' in enrollment ? enrollment.token : null}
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
