import { useEffect, useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import type { AttendanceRecord } from '../../types';
import { apiGetAttendancePhoto } from '../../services/apiClient';

interface AttendanceEvidenceImageProps {
  record: AttendanceRecord;
  alt: string;
  className?: string;
}

export function AttendanceEvidenceImage({
  record,
  alt,
  className = '',
}: AttendanceEvidenceImageProps) {
  const [source, setSource] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    const photoUrl = record.photoUrl.trim();

    setSource(null);
    setFailed(false);

    if (photoUrl.startsWith('data:image/')) {
      setSource(photoUrl);
      return () => {
        active = false;
      };
    }

    if (/^https?:\/\//i.test(photoUrl)) {
      setSource(photoUrl);
      return () => {
        active = false;
      };
    }

    if (photoUrl && !photoUrl.startsWith('/')) {
      setSource(`data:image/jpeg;base64,${photoUrl}`);
      return () => {
        active = false;
      };
    }

    if (!record.fotografiaId) {
      setFailed(true);
      return () => {
        active = false;
      };
    }

    void apiGetAttendancePhoto(record.id)
      .then((photo) => {
        const url = URL.createObjectURL(photo);
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        objectUrlRef.current = url;
        setSource(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        if (objectUrlRef.current === objectUrl) objectUrlRef.current = null;
      }
    };
  }, [record.fotografiaId, record.id, record.photoUrl]);

  if (!source) {
    return (
      <span
        className={`evidence-photo-placeholder ${className}`}
        role="img"
        aria-label={failed ? 'No se pudo cargar la fotografía' : 'Cargando fotografía'}
        style={{ display: 'flex' }}
      >
        <Camera size={20} />
      </span>
    );
  }

  return (
    <img
      src={source}
      alt={alt}
      className={className}
      onError={() => {
        if (objectUrlRef.current) {
          URL.revokeObjectURL(objectUrlRef.current);
          objectUrlRef.current = null;
        }
        setSource(null);
        setFailed(true);
      }}
    />
  );
}
