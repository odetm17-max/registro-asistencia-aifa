import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  RotateCcw,
  Save,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import type { AttendanceRecord, Employee, EventType } from '../../types';
import { EVENT_SEQUENCE } from '../../services/mockStorageService';
import { generateDemoPhoto } from '../../utils/exportUtils';
import type { ServerClock } from '../../hooks/useServerClock';

interface WebcamCaptureProps {
  employee: Employee;
  nextEvent: EventType | null;
  dailyLogs: AttendanceRecord[];
  clock: ServerClock;
  onSave: (photoUrl: string, eventType: EventType) => void;
  onCancel: () => void;
}

export function WebcamCapture({
  employee,
  nextEvent,
  dailyLogs,
  clock,
  onSave,
  onCancel,
}: WebcamCaptureProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [photoData, setPhotoData] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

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
          'No se detectó cámara disponible. Active los permisos del navegador o utilice la captura simulada para continuar.',
        );
      }
    };

    if (!photoData) {
      void startStream();
    }

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [photoData, stopStream]);

  const takePhoto = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;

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
    setPhotoData(canvas.toDataURL('image/jpeg', 0.85));
  };

  const takeSimulatedPhoto = () => {
    setPhotoData(
      generateDemoPhoto(employee.fullName, `Empleado ${employee.employeeNumber} · ${clock.time12}`),
    );
  };

  const retakePhoto = () => {
    setPhotoData(null);
  };

  const completedEvents = new Set(dailyLogs.map((log) => log.eventType));

  return (
    <div className="kiosk-stage animate-fade-in">
      <div className="capture-context">
        <div>
          <p className="capture-eyebrow">Registrando asistencia para</p>
          <h2 className="capture-name">{employee.fullName}</h2>
          <p className="capture-meta">
            No. <span className="mono">{employee.employeeNumber}</span> ·{' '}
            {employee.sede} · {employee.area}
          </p>
        </div>
        <div className="capture-context-actions">
          <span className="chip chip-navy">
            <Clock size={14} />
            {clock.time12}
          </span>
          <button type="button" onClick={onCancel} className="btn btn-ghost btn-md">
            <X size={16} />
            Cancelar
          </button>
        </div>
      </div>

      <div className="capture-card">
        <div className="capture-head">
          <p className="capture-next">
            <Camera size={20} />
            Siguiente evento: <strong>{nextEvent ?? 'Jornada completada'}</strong>
          </p>
          <div className="sequence-progress">
            {EVENT_SEQUENCE.map((event) => {
              const done = completedEvents.has(event);
              const isNext = event === nextEvent;
              return (
                <span
                  key={event}
                  title={event}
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
        </div>

        <div className="webcam">
          {photoData ? (
            <img
              src={photoData}
              alt={`Fotografía capturada de ${employee.fullName}`}
              className="webcam-photo"
            />
          ) : (
            <>
              <video ref={videoRef} muted playsInline />
              <canvas ref={canvasRef} className="hidden" />
              <div className="webcam-frame" />
              {cameraError && (
                <div className="webcam-overlay">
                  <VideoOff size={34} className="webcam-overlay-icon" />
                  <p className="webcam-overlay-text">{cameraError}</p>
                  <button
                    type="button"
                    onClick={takeSimulatedPhoto}
                    className="btn btn-primary btn-md"
                  >
                    Generar captura simulada
                  </button>
                </div>
              )}
            </>
          )}
          <span className="webcam-stamp">
            SERVIDOR · {clock.dateStr} {clock.timeStr}
          </span>
        </div>

        {photoData ? (
          <div className="photo-actions">
            <button
              type="button"
              onClick={retakePhoto}
              className="btn btn-outline btn-lg photo-btn"
            >
              <RotateCcw size={20} />
              Volver a tomar
            </button>
            <button
              type="button"
              onClick={() => nextEvent && onSave(photoData, nextEvent)}
              disabled={!nextEvent}
              className="btn btn-primary btn-lg photo-btn"
            >
              <Save size={20} />
              Guardar {nextEvent}
            </button>
          </div>
        ) : (
          <div>
            <div className="photo-actions">
              <button
                type="button"
                onClick={takePhoto}
                disabled={!!cameraError}
                className="btn btn-primary btn-lg photo-btn"
              >
                <Video size={20} />
                Capturar fotografía
              </button>
            </div>
            <p className="capture-note warn">
              <AlertTriangle size={18} />
              No se puede registrar la asistencia sin fotografía.
            </p>
          </div>
        )}
      </div>

      {dailyLogs.length > 0 && (
        <div className="kiosk-logs">
          <h3 className="kiosk-logs-title">
            Eventos registrados hoy ({dailyLogs.length}/4)
          </h3>
          <ul className="kiosk-logs-list">
            {dailyLogs.map((log) => (
              <li key={log.id} className="kiosk-log-item">
                <span className="kiosk-log-event">
                  <CheckCircle2 size={18} className="kiosk-log-check" />
                  {log.eventType}
                </span>
                <span className="kiosk-log-time">{log.time}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
