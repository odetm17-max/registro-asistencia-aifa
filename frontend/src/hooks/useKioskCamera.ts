import { useCallback, useEffect, useRef, useState } from 'react';

/** Mismas dimensiones y espejo que la captura del marcaje (WebcamCapture). */
const TARGET_WIDTH = 400;
const TARGET_HEIGHT = 300;

/**
 * Cámara frontal del Kiosco para el registro facial. Se mantiene encendida
 * entre capturas y se libera al desmontar o con `stop()` (antes de redirigir).
 */
export function useKioskCamera(enabled: boolean) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setReady(false);
  }, []);

  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    setError(null);
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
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
        setReady(true);
      } catch {
        if (!cancelled) {
          setError('No se detectó una cámara disponible o el permiso fue denegado. Active los permisos y reintente.');
        }
      }
    };
    void start();
    return () => {
      cancelled = true;
      stop();
    };
  }, [enabled, attempt, stop]);

  /** Cuadro actual como JPEG (data URL) o null si la cámara aún no está lista. */
  const capture = useCallback((): string | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return null;
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    const cropWidth = Math.min(sourceWidth, (sourceHeight * 4) / 3);
    canvas.width = TARGET_WIDTH;
    canvas.height = TARGET_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.save();
    ctx.translate(TARGET_WIDTH, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      video,
      (sourceWidth - cropWidth) / 2,
      0,
      cropWidth,
      sourceHeight,
      0,
      0,
      TARGET_WIDTH,
      TARGET_HEIGHT,
    );
    ctx.restore();
    return canvas.toDataURL('image/jpeg', 0.9);
  }, []);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { videoRef, canvasRef, ready, error, capture, stop, retry };
}
