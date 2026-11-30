-- ============================================================
-- Sistema de Asistencia - Base de Datos v1.1
-- (= migraciones init_v1 + p1_precision_auditoria)
-- PostgreSQL 14+
-- Zona horaria: America/Mexico_City
-- Ejecutar como superusuario o con permisos de CREATE EXTENSION
-- ============================================================

BEGIN;

-- ============================================================
-- 0. EXTENSIONES
-- ============================================================
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================
-- 1. ENUMS
-- ============================================================
CREATE TYPE estado_empleado      AS ENUM ('ACTIVO', 'INACTIVO');
CREATE TYPE tipo_asistencia      AS ENUM ('ENTRADA', 'SALIDA_A_COMER', 'REGRESO_DE_COMIDA', 'SALIDA');
CREATE TYPE estatus_puntualidad  AS ENUM ('A_TIEMPO', 'RETARDO', 'SALIDA_ANTICIPADA', 'NO_APLICA');
CREATE TYPE rol_admin            AS ENUM ('SUPERADMIN', 'ADMIN');
CREATE TYPE estado_carga         AS ENUM ('PENDIENTE', 'PROCESANDO', 'COMPLETADA', 'FALLIDA');

-- ============================================================
-- 2. FUNCIONES HELPER
-- ============================================================

-- Actualiza updated_at en cada UPDATE
CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Calcula fecha y hora de asistencias desde timestamp (zona MX)
CREATE OR REPLACE FUNCTION trigger_calc_asistencia_fecha_hora()
RETURNS TRIGGER AS $$
BEGIN
  NEW.fecha := (NEW.timestamp AT TIME ZONE 'America/Mexico_City')::date;
  NEW.hora  := (NEW.timestamp AT TIME ZONE 'America/Mexico_City')::time(0);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================
-- 3. CATÁLOGOS
-- ============================================================

-- 3.1 Sedes
CREATE TABLE cat_sedes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      VARCHAR(150) NOT NULL UNIQUE,
  descripcion VARCHAR(255),
  activa      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_cat_sedes_updated
  BEFORE UPDATE ON cat_sedes
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

-- 3.2 Áreas
CREATE TABLE cat_areas (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      VARCHAR(150) NOT NULL UNIQUE,
  descripcion VARCHAR(255),
  activa      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_cat_areas_updated
  BEFORE UPDATE ON cat_areas
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

-- 3.3 Turnos
CREATE TABLE cat_turnos (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre             VARCHAR(100) NOT NULL UNIQUE,
  hora_entrada       TIME NOT NULL,
  hora_salida        TIME NOT NULL,
  tolerancia_minutos INT  NOT NULL DEFAULT 0,
  activo             BOOLEAN NOT NULL DEFAULT TRUE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_tolerancia_positiva CHECK (tolerancia_minutos >= 0)
);

CREATE TRIGGER trg_cat_turnos_updated
  BEFORE UPDATE ON cat_turnos
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

-- ============================================================
-- 4. EMPLEADOS  (PK = numero_empleado)
-- ============================================================
CREATE TABLE empleados (
  numero_empleado VARCHAR(50) PRIMARY KEY,
  nombre_completo VARCHAR(200) NOT NULL,
  sede_id         UUID,
  area_id         UUID,
  turno_id        UUID,
  estado          estado_empleado NOT NULL DEFAULT 'ACTIVO',
  fecha_baja      TIMESTAMPTZ,              -- baja lógica (solo INACTIVO)
  motivo_baja     VARCHAR(255),
  fecha_registro  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_empleado_baja_inactivo
    CHECK (estado = 'INACTIVO' OR (fecha_baja IS NULL AND motivo_baja IS NULL)),
  CONSTRAINT chk_numero_empleado_digitos CHECK (numero_empleado ~ '^[0-9]{1,50}$'),
  CONSTRAINT fk_empleado_sede  FOREIGN KEY (sede_id)  REFERENCES cat_sedes(id)  ON DELETE RESTRICT,
  CONSTRAINT fk_empleado_area  FOREIGN KEY (area_id)  REFERENCES cat_areas(id)  ON DELETE RESTRICT,
  CONSTRAINT fk_empleado_turno FOREIGN KEY (turno_id) REFERENCES cat_turnos(id) ON DELETE RESTRICT
);

CREATE INDEX idx_empleados_sede   ON empleados(sede_id);
CREATE INDEX idx_empleados_area   ON empleados(area_id);
CREATE INDEX idx_empleados_turno  ON empleados(turno_id);
CREATE INDEX idx_empleados_estado ON empleados(estado);

CREATE TRIGGER trg_empleados_updated
  BEFORE UPDATE ON empleados
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

-- ============================================================
-- 5. ADMINISTRADORES
-- ============================================================
CREATE TABLE administradores (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      VARCHAR(100) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  nombre        VARCHAR(150) NOT NULL,
  rol           rol_admin NOT NULL DEFAULT 'ADMIN',
  activo        BOOLEAN NOT NULL DEFAULT TRUE,
  email                 VARCHAR(150),      -- normalizado en minúsculas por Express
  debe_cambiar_password BOOLEAN NOT NULL DEFAULT FALSE,
  ultimo_acceso         TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX administradores_email_key ON administradores(email);

CREATE TRIGGER trg_administradores_updated
  BEFORE UPDATE ON administradores
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

-- ============================================================
-- 6. BIOMETRÍA (reconocimiento facial)
-- ============================================================
CREATE TABLE biometria_empleado (
  numero_empleado  VARCHAR(50) PRIMARY KEY,
  face_descriptor  JSONB NOT NULL,          -- embedding VGG-Face (4096 dims, DeepFace)
  fotos_referencia JSONB,                   -- array de rutas de fotos de alta
  activa           BOOLEAN NOT NULL DEFAULT TRUE,
  registrada_por   UUID,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_biometria_empleado
    FOREIGN KEY (numero_empleado) REFERENCES empleados(numero_empleado) ON DELETE CASCADE,
  CONSTRAINT fk_biometria_admin
    FOREIGN KEY (registrada_por)  REFERENCES administradores(id) ON DELETE SET NULL
);

CREATE TRIGGER trg_biometria_updated
  BEFORE UPDATE ON biometria_empleado
  FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();

-- ============================================================
-- 7. ASISTENCIAS
-- ============================================================
CREATE TABLE asistencias (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_empleado     VARCHAR(50) NOT NULL,
  tipo_asistencia     tipo_asistencia NOT NULL,
  estatus_puntualidad estatus_puntualidad NOT NULL DEFAULT 'NO_APLICA',
  minutos_retardo           INT,             -- minutos reales vs. hora de entrada del turno
  minutos_salida_anticipada INT,             -- minutos antes de la hora de salida del turno
  turno_id            UUID,                  -- snapshot del turno aplicado
  fecha               DATE NOT NULL DEFAULT CURRENT_DATE,
  hora                TIME(0) NOT NULL DEFAULT LOCALTIME(0),
  timestamp           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_asistencia_empleado
    FOREIGN KEY (numero_empleado) REFERENCES empleados(numero_empleado) ON DELETE RESTRICT,
  CONSTRAINT fk_asistencia_turno
    FOREIGN KEY (turno_id) REFERENCES cat_turnos(id) ON DELETE RESTRICT,
  CONSTRAINT uq_asistencia_dia_tipo UNIQUE (numero_empleado, fecha, tipo_asistencia),
  CONSTRAINT chk_minutos_retardo CHECK (minutos_retardo IS NULL OR minutos_retardo >= 0),
  CONSTRAINT chk_minutos_salida_anticipada
    CHECK (minutos_salida_anticipada IS NULL OR minutos_salida_anticipada >= 0)
);

CREATE INDEX idx_asistencias_fecha          ON asistencias(fecha);
CREATE INDEX idx_asistencias_timestamp      ON asistencias(timestamp);
CREATE INDEX idx_asistencias_empleado_fecha ON asistencias(numero_empleado, fecha DESC);

CREATE TRIGGER trg_asistencia_fecha_hora
  BEFORE INSERT OR UPDATE OF timestamp ON asistencias
  FOR EACH ROW EXECUTE FUNCTION trigger_calc_asistencia_fecha_hora();

-- ============================================================
-- 8. FOTOGRAFÍAS
-- ============================================================
CREATE TABLE fotografias (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asistencia_id   UUID NOT NULL,
  ruta_referencia VARCHAR(500) NOT NULL,
  fecha_captura   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_foto_asistencia
    FOREIGN KEY (asistencia_id) REFERENCES asistencias(id) ON DELETE CASCADE
);

CREATE INDEX idx_fotografias_asistencia ON fotografias(asistencia_id);

-- ============================================================
-- 9. CARGAS MASIVAS
-- ============================================================
CREATE TABLE cargas_masivas (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  administrador_id UUID NOT NULL,
  nombre_archivo   VARCHAR(255) NOT NULL,
  estado           estado_carga NOT NULL DEFAULT 'PENDIENTE',
  total_filas      INT NOT NULL DEFAULT 0,
  insertados       INT NOT NULL DEFAULT 0,
  actualizados     INT NOT NULL DEFAULT 0,
  fallidos         INT NOT NULL DEFAULT 0,
  detalle_errores  JSONB,
  fecha_carga      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_carga_admin
    FOREIGN KEY (administrador_id) REFERENCES administradores(id) ON DELETE RESTRICT
);

CREATE INDEX idx_cargas_admin ON cargas_masivas(administrador_id);

-- ============================================================
-- 10. AUDITORÍA
-- ============================================================
CREATE TABLE auditoria_logs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  administrador_id UUID,
  accion           VARCHAR(100) NOT NULL,
  entidad_afectada VARCHAR(50)  NOT NULL,
  referencia_id    VARCHAR(100),
  detalle          JSONB,
  ip_origen        VARCHAR(45),
  timestamp        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_auditoria_admin
    FOREIGN KEY (administrador_id) REFERENCES administradores(id) ON DELETE SET NULL
);

CREATE INDEX idx_auditoria_admin     ON auditoria_logs(administrador_id);
CREATE INDEX idx_auditoria_timestamp ON auditoria_logs(timestamp DESC);
CREATE INDEX idx_auditoria_entidad   ON auditoria_logs(entidad_afectada, referencia_id);

COMMIT;

-- ============================================================
-- FIN
-- ============================================================

