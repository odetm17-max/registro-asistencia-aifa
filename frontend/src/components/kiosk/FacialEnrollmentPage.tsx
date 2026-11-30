import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  LoaderCircle,
  RotateCcw,
  ScanFace,
  Video,
  VideoOff,
} from 'lucide-react';
import type { Employee } from '../../types';
import {
  apiGetEnrollmentSession,
  apiUploadEnrollmentCapture,
} from '../../services/apiClient';
import { useKioskCamera } from '../../hooks/useKioskCamera';
import {
  ENROLLMENT_STEPS_TOTAL,
  buildReturnUrlWithResult,
  type EnrollmentOutcome,
} from '../../utils/facialEnrollment';
import { BrandLogo } from '../BrandLogo';

const STEPS = [
  'Mira de frente a la cámara',
  'Gira ligeramente el rostro hacia la izquierda',
  'Gira ligeramente el rostro hacia la derecha',
] as const;

/** Segundos antes de volver al Admin tras completar las 3 capturas. */
const REDIRECT_SECONDS = 3;

interface FacialEnrollmentPageProps {
  /** Número validado desde la URL, o null si la URL traía uno inválido. */
  employeeNumber: string | null;
  /** Autorización firmada por Express (token de enrolamiento), solo en memoria. */
  token: string | null;
  /** Error de la URL (p. ej. número inválido). */
  requestError?: string | null;
  returnUrl: string;
}

type LookupState =
  | { status: 'loading' }
  | { status: 'found'; employee: Employee }
  | { status: 'not-found' }
  | { status: 'error'; message: string };

/**
 * Modo exclusivo de registro del rostro base. NO registra asistencia: no llama
 * a POST /api/asistencias. Requiere la autorización (token) que emite Express
 * a un administrador; cada captura va a POST /api/biometria/enrolamiento/fotos
 * y Express la reenvía al servicio facial interno con su clave.
 */
export function FacialEnrollmentPage({
  employeeNumber,
  token,
  requestError,
  returnUrl,
}: FacialEnrollmentPageProps) {
  const [lookup, setLookup] = useState<LookupState>(
    employeeNumber && token
      ? { status: 'loading' }
      : { status: 'error', message: requestError ?? 'Solicitud de registro inválida.' },
  );
  const [photos, setPhotos] = useState<(string | null)[]>(() => STEPS.map(() => null));
  const [uploading, setUploading] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);
  const [lastAttempt, setLastAttempt] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const leavingRef = useRef(false);

  const completedCount = photos.filter(Boolean).length;
  const done = completedCount === ENROLLMENT_STEPS_TOTAL;
  const currentStep = photos.findIndex((photo) => !photo);
  const employee = lookup.status === 'found' ? lookup.employee : null;
  const camera = useKioskCamera(!!employee && !done);

  // Express valida la autorización (firma, expiración, admin activo) y devuelve
  // SOLO el empleado para el que se emitió; el número de la URL debe coincidir.
  useEffect(() => {
    if (!employeeNumber || !token) return;
    let cancelled = false;
    apiGetEnrollmentSession(token)
      .then((session) => {
        if (cancelled) return;
        if (session.employee.employeeNumber !== employeeNumber) {
          setLookup({ status: 'error', message: 'La autorización no corresponde a este empleado.' });
          return;
        }
        setLookup({ status: 'found', employee: session.employee });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLookup({
          status: 'error',
          message: error instanceof Error ? error.message : 'No se pudo consultar al empleado.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [employeeNumber, token]);

  const leave = useCallback(
    (outcome: EnrollmentOutcome) => {
      if (leavingRef.current) return;
      leavingRef.current = true;
      camera.stop();
      window.location.assign(
        buildReturnUrlWithResult(returnUrl, {
          outcome,
          employeeNumber: employeeNumber ?? '0',
          captures: completedCount,
        }),
      );
    },
    [camera, completedCount, employeeNumber, returnUrl],
  );

  // Confirmación breve y regreso automático al Admin
  useEffect(() => {
    if (!done) return undefined;
    camera.stop();
    setCountdown(REDIRECT_SECONDS);
    const interval = window.setInterval(() => {
      setCountdown((value) => (value === null ? null : Math.max(0, value - 1)));
    }, 1000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  useEffect(() => {
    if (countdown === 0) leave('completado');
  }, [countdown, leave]);

  const captureStep = async () => {
    if (!employee || !token || currentStep < 0 || uploading) return;
    const photo = camera.capture();
    if (!photo) {
      setStepError('La cámara aún no está lista. Espere un momento o reintente la cámara.');
      return;
    }
    setLastAttempt(photo);
    setStepError(null);
    setUploading(true);
    try {
      // Express valida el JPEG y lo reenvía al servicio facial con la clave interna
      await apiUploadEnrollmentCapture(token, photo);
      setPhotos((current) => current.map((value, index) => (index === currentStep ? photo : value)));
      setLastAttempt(null);
    } catch (error) {
      // Error real del servicio facial (0 rostros, más de 1, duplicado…): se repite solo este paso
      setStepError(error instanceof Error ? error.message : 'No se pudo registrar la fotografía.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="kiosk-page">
      <header className="kiosk-top">
        <BrandLogo className="h-8 md:h-9" wrapperClassName="kiosk-logo" />
        <button
          type="button"
          onClick={() => leave('cancelado')}
          disabled={uploading}
          className="btn btn-outline btn-md"
        >
          <ArrowLeft size={16} />
          Cancelar y volver al Admin
        </button>
      </header>

      <div
        role="status"
        className="mx-4 mt-3 flex items-center justify-center gap-2 rounded-xl border-2 border-amber-400 bg-amber-100 px-4 py-3 text-center text-sm font-extrabold uppercase tracking-wide text-amber-900 md:text-base"
      >
        <ScanFace size={20} className="shrink-0" />
        MODO REGISTRO DE ROSTRO BASE — NO ES ASISTENCIA
      </div>

      <main className="kiosk-main">
        <div className="kiosk-stage animate-fade-in">
          <div className="capture-card">
            <div className="capture-head">
              <p className="capture-next">
                <Camera size={20} />
                {employee
                  ? `${employee.fullName} · No. ${employee.employeeNumber}`
                  : lookup.status === 'loading'
                    ? 'Consultando empleado…'
                    : 'Registro facial no disponible'}
              </p>
              {employee && (
                <span className="chip chip-navy">
                  {done ? 'Completado' : `Paso ${currentStep + 1} de ${ENROLLMENT_STEPS_TOTAL}`}
                </span>
              )}
            </div>

            {lookup.status === 'not-found' && (
              <div className="alert-banner" role="alert">
                <AlertTriangle size={18} className="shrink-0" />
                El empleado {employeeNumber} no existe en el directorio. Regístrelo primero en el panel Admin.
              </div>
            )}
            {lookup.status === 'error' && (
              <div className="alert-banner" role="alert">
                <AlertTriangle size={18} className="shrink-0" />
                {lookup.message}
              </div>
            )}
            {employee?.status === 'INACTIVO' && !done && (
              <p className="capture-note warn">
                <AlertTriangle size={18} />
                El empleado está INACTIVO: se registrará su rostro, pero no podrá marcar asistencia hasta reactivarlo.
              </p>
            )}

            {employee && (
              <>
                {!done && (
                  <p className="mt-2 text-center text-lg font-extrabold text-slate-900 md:text-xl">
                    {currentStep + 1} de {ENROLLMENT_STEPS_TOTAL}: {STEPS[currentStep]}
                  </p>
                )}

                <div className="webcam">
                  {done ? (
                    <div className="webcam-overlay">
                      <CheckCircle2 size={44} className="text-emerald-400" />
                      <p className="webcam-overlay-text">
                        Rostro base registrado con {ENROLLMENT_STEPS_TOTAL} capturas.
                        Volviendo al panel Admin en {countdown ?? REDIRECT_SECONDS} s…
                      </p>
                      <button type="button" onClick={() => leave('completado')} className="btn btn-primary btn-md">
                        Volver ahora
                      </button>
                    </div>
                  ) : (
                    <>
                      <video ref={camera.videoRef} muted playsInline />
                      <canvas ref={camera.canvasRef} className="hidden" />
                      <div className={`webcam-frame ${uploading ? 'is-scanning' : ''}`}>
                        <div className="webcam-face-guide">
                          <span className="webcam-face-label">Rostro</span>
                        </div>
                      </div>
                      {camera.error && (
                        <div className="webcam-overlay">
                          <VideoOff size={34} className="webcam-overlay-icon" />
                          <p className="webcam-overlay-text">{camera.error}</p>
                          <button type="button" onClick={camera.retry} className="btn btn-outline btn-md">
                            <Video size={16} />
                            Reintentar cámara
                          </button>
                        </div>
                      )}
                      {uploading && (
                        <div className="webcam-recognizing">
                          <LoaderCircle size={30} className="animate-spin" />
                          Validando rostro y guardando referencia…
                        </div>
                      )}
                    </>
                  )}
                </div>

                {stepError && (
                  <div className="alert-banner" role="alert">
                    <AlertTriangle size={18} className="shrink-0" />
                    <span>
                      Paso {currentStep + 1} no registrado: {stepError} Las capturas anteriores se conservan.
                    </span>
                  </div>
                )}

                {!done && (
                  <div className="photo-actions">
                    <button
                      type="button"
                      onClick={() => void captureStep()}
                      disabled={uploading || !camera.ready}
                      className="btn btn-primary btn-lg photo-btn"
                    >
                      {uploading ? (
                        <LoaderCircle size={20} className="animate-spin" />
                      ) : stepError ? (
                        <RotateCcw size={20} />
                      ) : (
                        <Camera size={20} />
                      )}
                      {uploading
                        ? 'Guardando captura…'
                        : stepError
                          ? `Repetir paso ${currentStep + 1}`
                          : `Capturar paso ${currentStep + 1} de ${ENROLLMENT_STEPS_TOTAL}`}
                    </button>
                  </div>
                )}

                <ol className="mt-3 grid grid-cols-3 gap-3" aria-label="Capturas del registro facial">
                  {STEPS.map((label, index) => {
                    const photo = photos[index];
                    const isCurrent = index === currentStep;
                    const preview = photo ?? (isCurrent && stepError ? lastAttempt : null);
                    return (
                      <li
                        key={label}
                        className={`overflow-hidden rounded-xl border-2 text-center ${
                          photo
                            ? 'border-emerald-500'
                            : isCurrent
                              ? stepError
                                ? 'border-red-500'
                                : 'border-amber-400'
                              : 'border-slate-200'
                        }`}
                      >
                        <div className="flex aspect-[4/3] items-center justify-center bg-slate-100">
                          {preview ? (
                            <img src={preview} alt={`Captura ${index + 1}`} className="h-full w-full object-cover" />
                          ) : (
                            <span className="text-2xl font-extrabold text-slate-300">{index + 1}</span>
                          )}
                        </div>
                        <p className="px-1 py-1.5 text-[11px] font-bold text-slate-600">
                          {photo ? '✓ ' : ''}
                          {label}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              </>
            )}

            {!employee && lookup.status !== 'loading' && (
              <div className="photo-actions">
                <button type="button" onClick={() => leave('cancelado')} className="btn btn-primary btn-lg photo-btn">
                  <ArrowLeft size={20} />
                  Volver al Admin
                </button>
              </div>
            )}

            <p className="capture-note warn">
              <AlertTriangle size={18} />
              Este modo solo registra referencias faciales. Para marcar asistencia use la terminal normal del Kiosco.
            </p>
          </div>
        </div>
      </main>

      <footer className="kiosk-footer">
        Registro biométrico · Sistema Web de Registro de Asistencia · Carga-Aerea.com
      </footer>
    </div>
  );
}
