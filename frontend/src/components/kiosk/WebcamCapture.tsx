import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  LoaderCircle,
  RotateCcw,
  Save,
  Video,
  VideoOff,
} from 'lucide-react';
import {
  EVENT_TYPE_LABELS,
  punctualityLabel,
  type AttendanceRecord,
  type Employee,
  type EventType,
} from '../../types';
import {
  EVENT_SEQUENCE,
  evaluatePunctuality,
} from '../../services/mockStorageService';
import type { ServerClock } from '../../hooks/useServerClock';

interface WebcamCaptureProps {
  clock: ServerClock;
  capturedEmployee: Employee | null;
  capturedPhoto: string | null;
  captureMissed: boolean;
  captureMessage: string | null;
  dailyLogs: AttendanceRecord[];
  dailyLogsSyncing: boolean;
  nextEvent: EventType | null;
  onCapture: (photoUrl: string) => Promise<void>;
  onRetake: () => void;
  onSave: (photoUrl: string, eventType: EventType) => Promise<void>;
}

export function WebcamCapture({
  clock,
  capturedEmployee,
  capturedPhoto,
  captureMissed,
  captureMessage,
  dailyLogs,
  dailyLogsSyncing,
  nextEvent,
  onCapture,
  onRetake,
  onSave,
}: WebcamCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recognizing, setRecognizing] = useState(false);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;

    const startStream = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('unsupported');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch {
        setCameraError(
          'No se detectó una cámara disponible. Active los permisos para continuar.',
        );
      }
    };

    if (!capturedPhoto && !cameraError) void startStream();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [capturedPhoto, cameraError, stopStream]);

  const commitCapture = async (photoUrl: string) => {
    stopStream();
    setRecognizing(true);
    try {
      await onCapture(photoUrl);
    } finally {
      setRecognizing(false);
    }
  };

  const takePhoto = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) {
      setCameraError('La cámara aún no está lista. Active los permisos o reintente.');
      return;
    }

    const targetWidth = 400;
    const targetHeight = 300;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    const cropWidth = Math.min(sourceWidth, (sourceHeight * 4) / 3);
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.translate(targetWidth, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      video,
      (sourceWidth - cropWidth) / 2,
      0,
      cropWidth,
      sourceHeight,
      0,
      0,
      targetWidth,
      targetHeight,
    );
    ctx.restore();
    await commitCapture(canvas.toDataURL('image/jpeg', 0.85));
  };

  const completedEvents = new Set(dailyLogs.map((log) => log.eventType));
  const punctuality = nextEvent
    ? evaluatePunctuality(nextEvent, clock.timeStr)
    : null;
  const punctualityStyle =
    punctuality?.status === 'RETARDO'
      ? { backgroundColor: '#FBEAEC', color: '#C82333' }
      : punctuality?.status === 'A_TIEMPO'
        ? { backgroundColor: '#E6F6F0', color: '#0E9F6E' }
        : { backgroundColor: '#EDF0F7', color: '#1C2A52' };

  return (
    <div className="kiosk-stage animate-fade-in">
      {capturedPhoto && (
        <>
          {captureMissed || capturedEmployee?.status === 'INACTIVO' ? (
            <div className="inactive-card animate-scale-in">
              <div className="inactive-row">
                <div className="inactive-icon">
                  <AlertTriangle size={28} />
                </div>
                <div className="inactive-body">
                  <p className="inactive-kicker">
                    {captureMissed
                      ? 'Identidad no reconocida'
                      : `Registro bloqueado · Empleado ${capturedEmployee?.employeeNumber}`}
                  </p>
                  <h3 className="inactive-name">
                    {captureMissed
                      ? 'No se encontró una identidad válida para registrar asistencia.'
                      : capturedEmployee?.fullName}
                  </h3>
                  <div className="alert-banner">
                    <AlertTriangle size={18} className="shrink-0" />
                    {captureMissed
                      ? captureMessage || 'No se encontró un empleado registrado. Intente capturar la foto nuevamente.'
                      : 'El empleado se encuentra INACTIVO y no puede registrar asistencia.'}
                  </div>
                  <button
                    type="button"
                    onClick={onRetake}
                    className="btn btn-wine btn-lg inactive-btn"
                  >
                    <RotateCcw size={20} />
                    Volver a tomar / Reintentar
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="capture-context">
              <div>
                <p className="capture-eyebrow">Empleado identificado</p>
                <h2 className="capture-name">{capturedEmployee?.fullName}</h2>
                <p className="capture-meta">
                  No. <span className="mono">{capturedEmployee?.employeeNumber}</span> ·{' '}
                  {capturedEmployee?.sede || '—'} ·{' '}
                  {capturedEmployee?.area || '—'}
                </p>
              </div>
              <div className="capture-context-actions">
                {punctuality && (
                  <span
                    className="chip"
                    style={punctualityStyle}
                  >
                    {punctualityLabel(punctuality.status, punctuality.lateMinutes)}
                  </span>
                )}
              </div>
            </div>
          )}
        </>
      )}

      <div className="capture-card">
        <div className="capture-head">
          <p className="capture-next">
            <Camera size={20} />
            {capturedPhoto
              ? captureMissed
                ? 'Identidad no reconocida'
                : dailyLogsSyncing
                  ? 'Consultando eventos del día...'
                  : `Siguiente evento: ${nextEvent ? EVENT_TYPE_LABELS[nextEvent] : 'Jornada completada'}`
              : capturedEmployee && !recognizing
                ? dailyLogsSyncing
                  ? 'Consultando eventos del día...'
                  : `Siguiente evento: ${nextEvent ? EVENT_TYPE_LABELS[nextEvent] : 'Jornada completada'}`
                : 'Registro fotográfico'}
          </p>
          {capturedEmployee && !captureMissed && !recognizing && !dailyLogsSyncing && (
            <div className="sequence-progress">
              {EVENT_SEQUENCE.map((event) => {
                const done = completedEvents.has(event);
                const isNext = event === nextEvent;
                return (
                  <span
                    key={event}
                    title={EVENT_TYPE_LABELS[event]}
                    className={`seq-dot ${done ? 'done' : isNext ? 'next' : ''}`}
                  >
                    {done ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      EVENT_SEQUENCE.indexOf(event) + 1
                    )}
                  </span>
                );
              })}
            </div>
          )}
          {!capturedPhoto && (
            <span className="chip chip-navy">
              <Clock size={14} />
              {clock.time12}
            </span>
          )}
        </div>

        <div className="webcam">
          {capturedPhoto ? (
            <img
              src={capturedPhoto}
              alt="Fotografía capturada del evento"
              className="webcam-photo"
            />
          ) : (
            <>
              <video ref={videoRef} muted playsInline />
              <canvas ref={canvasRef} className="hidden" />
              <div className="webcam-frame">
                <div className="flex h-56 w-40 flex-col items-center justify-end rounded-[50%] border-2 border-dashed border-white/60">
                  <span className="-mb-5 rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white">
                    Rostro
                  </span>
                </div>
              </div>
              {cameraError && (
                <div className="webcam-overlay">
                  <VideoOff size={34} className="webcam-overlay-icon" />
                  <p className="webcam-overlay-text">{cameraError}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCameraError(null)}
                      className="btn btn-outline btn-md"
                    >
                      <Video size={16} />
                      Reintentar cámara
                    </button>
                  </div>
                </div>
              )}
              {recognizing && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/65 text-center text-sm font-bold text-white">
                  <LoaderCircle size={30} className="animate-spin" />
                  Analizando rostro y buscando coincidencia...
                </div>
              )}
            </>
          )}
          <span className="webcam-stamp">
            SERVIDOR · {clock.dateStr} {clock.timeStr}
          </span>
        </div>

        {capturedPhoto ? (
          <div className="photo-actions">
            <button
              type="button"
              onClick={onRetake}
              className="btn btn-outline btn-lg photo-btn"
            >
              <RotateCcw size={20} />
              Volver a tomar
            </button>
            {!captureMissed && capturedEmployee?.status === 'ACTIVO' && (
              <button
                type="button"
                onClick={() => capturedPhoto && nextEvent && void onSave(capturedPhoto, nextEvent)}
                disabled={!nextEvent || dailyLogsSyncing}
                className="btn btn-primary btn-lg photo-btn"
              >
                <Save size={20} />
                {dailyLogsSyncing
                  ? 'Consultando eventos...'
                  : `Confirmar ${nextEvent ? EVENT_TYPE_LABELS[nextEvent] : ''}`}
              </button>
            )}
          </div>
        ) : (
          <div>
            <div className="photo-actions">
              <button
                type="button"
                onClick={takePhoto}
                disabled={recognizing || Boolean(cameraError)}
                className="btn btn-primary btn-lg photo-btn"
              >
                {recognizing ? <LoaderCircle size={20} className="animate-spin" /> : <Video size={20} />}
                {recognizing ? 'Reconociendo rostro...' : 'Capturar fotografía'}
              </button>
              {capturedEmployee && !recognizing && (
                <button
                  type="button"
                  onClick={onRetake}
                  className="btn btn-outline btn-lg photo-btn"
                >
                  <RotateCcw size={20} />
                  Cambiar empleado
                </button>
              )}
            </div>
            {capturedEmployee && !recognizing && (
              <div className="capture-context">
                <div>
                  <p className="capture-eyebrow">Empleado en curso</p>
                  <h2 className="capture-name">{capturedEmployee.fullName}</h2>
                  <p className="capture-meta">
                    No. <span className="mono">{capturedEmployee.employeeNumber}</span> ·{' '}
                    {capturedEmployee.sede} · {capturedEmployee.area}
                  </p>
                </div>
              </div>
            )}
            <p className="capture-note warn">
              <AlertTriangle size={18} />
              Se requiere 1 fotografía por evento · 4 al día.
            </p>
          </div>
        )}

        {capturedEmployee && !recognizing && !dailyLogsSyncing && dailyLogs.length > 0 && (
          <div className="kiosk-logs">
            <h3 className="kiosk-logs-title">
              Historial de hoy ({dailyLogs.length}/4)
            </h3>
            <ul className="kiosk-logs-list">
              {dailyLogs.map((log) => (
                <li key={log.id} className="kiosk-log-item">
                  <span className="kiosk-log-event">
                    <CheckCircle2 size={18} className="kiosk-log-check" />
                    {EVENT_TYPE_LABELS[log.eventType] ?? log.eventType}
                  </span>
                  <span className="kiosk-log-time">
                    {log.time} ·{' '}
                    {punctualityLabel(log.punctualityStatus, log.lateMinutes)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {capturedPhoto && !captureMissed && captureMessage && (
          <div className="alert-banner" role="alert">
            <AlertTriangle size={18} className="shrink-0" />
            {captureMessage}
          </div>
        )}
      </div>
    </div>
  );
}
