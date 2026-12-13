# syntax=docker/dockerfile:1
# ============================================================
# Microservicio de reconocimiento facial (FastAPI + DeepFace sobre ONNX Runtime)
# Solo accesible desde Express por la red interna de Docker (expose 8000, sin ports).
# Contexto de build: servicio-reconocimiento-facial/
# ============================================================

ARG PYTHON_IMAGE=python:3.12-slim

# ---------- Etapa 1: entorno virtual + pesos de DeepFace ----------
FROM ${PYTHON_IMAGE} AS build
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    DEEPFACE_HOME=/opt/deepface

# Librerías de sistema que necesita OpenCV al importarse
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 \
 && rm -rf /var/lib/apt/lists/*

RUN python -m venv /opt/venv
ENV PATH=/opt/venv/bin:$PATH

COPY requirements.txt .
RUN pip install --upgrade pip \
 && pip install -r requirements.txt

# Descarga y valida los pesos DURANTE el build (el contenedor no descarga nada al
# arrancar ni en la primera petición): Facenet512 para reconocimiento (~90 MB) y
# YuNet como detector de rostros, con puntos de los ojos para alinear (~230 KB).
RUN mkdir -p "$DEEPFACE_HOME" \
 && python -c "from deepface import DeepFace; DeepFace.build_model(model_name='Facenet512'); DeepFace.build_model(model_name='yunet', task='face_detector'); print('Facenet512 + YuNet listos')" \
 && test -s "$DEEPFACE_HOME/.deepface/weights/facenet512_weights.onnx" \
 && test -s "$DEEPFACE_HOME/.deepface/weights/face_detection_yunet_2023mar.onnx"

# ---------- Etapa 2: runtime, usuario no-root ----------
FROM ${PYTHON_IMAGE} AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH=/opt/venv/bin:$PATH \
    DEEPFACE_HOME=/opt/deepface \
    AIFA_FACIAL_DATA_DIR=/var/lib/aifa/biometria \
    TZ=America/Mexico_City \
    OMP_NUM_THREADS=2

RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 tzdata \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 10001 aifa \
 && useradd --system --uid 10001 --gid aifa --home-dir /home/aifa --create-home --shell /usr/sbin/nologin aifa \
 && mkdir -p /var/lib/aifa/biometria/fotos \
 && chown -R aifa:aifa /var/lib/aifa \
 && chmod 0700 /var/lib/aifa/biometria

# venv y pesos propiedad de root (solo lectura para el servicio)
COPY --from=build /opt/venv /opt/venv
COPY --from=build /opt/deepface /opt/deepface

# Permitir que el usuario no-root lea los modelos de DeepFace.
RUN chmod 0644 \
    /opt/deepface/.deepface/weights/facenet512_weights.onnx \
    /opt/deepface/.deepface/weights/face_detection_yunet_2023mar.onnx

WORKDIR /app
COPY app.py reindexar_embeddings.py ./

USER aifa
EXPOSE 8000

# /health público solo indica ok/listo; no requiere la clave interna
HEALTHCHECK --interval=30s --timeout=10s --start-period=120s --retries=3 \
  CMD python -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=8).status == 200 else 1)"

# Un solo worker: Facenet512 + YuNet sobre ONNX Runtime ocupan ~300–500 MB de RAM (EC2 Free Tier)
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-server-header", "--timeout-keep-alive", "15"]
