-- ============================================================
-- Sistema de Asistencia - Migración v1.1 (P1: precisión, auditoría y cuentas)
-- PostgreSQL 14+ · Zona horaria de negocio: America/Mexico_City
-- ============================================================

-- ------------------------------------------------------------
-- 0. PRECHEQUEO: números de empleado solo con dígitos
--    (misma regla que el microservicio facial). Aborta con un
--    mensaje claro en lugar de un error genérico de CHECK.
-- ------------------------------------------------------------
DO $$
DECLARE
  invalidos INT;
  ejemplos  TEXT;
BEGIN
  SELECT COUNT(*), string_agg(numero_empleado, ', ' ORDER BY numero_empleado)
    INTO invalidos, ejemplos
    FROM (
      SELECT numero_empleado FROM empleados
      WHERE numero_empleado !~ '^[0-9]{1,50}$'
      LIMIT 20
    ) AS t;
  IF invalidos > 0 THEN
    RAISE EXCEPTION
      'Migración v1.1 detenida: al menos % número(s) de empleado no son solo dígitos (ej.: %). Corríjalos antes de aplicar.',
      invalidos, ejemplos;
  END IF;
END
$$;

-- ------------------------------------------------------------
-- 1. ASISTENCIAS: minutos reales de retardo / salida anticipada
-- ------------------------------------------------------------
ALTER TABLE asistencias
  ADD COLUMN minutos_retardo           INT NULL,
  ADD COLUMN minutos_salida_anticipada INT NULL,
  ADD CONSTRAINT chk_minutos_retardo
    CHECK (minutos_retardo IS NULL OR minutos_retardo >= 0),
  ADD CONSTRAINT chk_minutos_salida_anticipada
    CHECK (minutos_salida_anticipada IS NULL OR minutos_salida_anticipada >= 0);

-- Relleno APROXIMADO de históricos con el turno guardado en cada asistencia.
-- (Si el turno se editó después, el valor puede diferir del momento original.)
UPDATE asistencias AS a
   SET minutos_retardo = GREATEST(
         0,
         FLOOR(EXTRACT(EPOCH FROM (a.hora - t.hora_entrada)) / 60)::int
       )
  FROM cat_turnos AS t
 WHERE a.turno_id = t.id
   AND a.estatus_puntualidad = 'RETARDO'
   AND a.tipo_asistencia = 'ENTRADA';

UPDATE asistencias AS a
   SET minutos_salida_anticipada = GREATEST(
         0,
         CEIL(EXTRACT(EPOCH FROM (t.hora_salida - a.hora)) / 60)::int
       )
  FROM cat_turnos AS t
 WHERE a.turno_id = t.id
   AND a.estatus_puntualidad = 'SALIDA_ANTICIPADA'
   AND a.tipo_asistencia = 'SALIDA';

-- ------------------------------------------------------------
-- 2. EMPLEADOS: baja lógica con fecha y motivo + regla de número
-- ------------------------------------------------------------
ALTER TABLE empleados
  ADD COLUMN fecha_baja  TIMESTAMPTZ NULL,
  ADD COLUMN motivo_baja VARCHAR(255) NULL,
  ADD CONSTRAINT chk_empleado_baja_inactivo
    CHECK (estado = 'INACTIVO' OR (fecha_baja IS NULL AND motivo_baja IS NULL)),
  ADD CONSTRAINT chk_numero_empleado_digitos
    CHECK (numero_empleado ~ '^[0-9]{1,50}$');

-- ------------------------------------------------------------
-- 3. ADMINISTRADORES: email, cambio obligatorio y último acceso
-- ------------------------------------------------------------
ALTER TABLE administradores
  ADD COLUMN email                 VARCHAR(150) NULL,
  ADD COLUMN debe_cambiar_password BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN ultimo_acceso         TIMESTAMPTZ NULL;

-- Express guarda el email normalizado en minúsculas.
CREATE UNIQUE INDEX administradores_email_key ON administradores(email);

-- ------------------------------------------------------------
-- 4. AUDITORÍA: conservar la bitácora aunque se elimine el admin
-- ------------------------------------------------------------
ALTER TABLE auditoria_logs DROP CONSTRAINT fk_auditoria_admin;
ALTER TABLE auditoria_logs
  ADD CONSTRAINT fk_auditoria_admin
    FOREIGN KEY (administrador_id) REFERENCES administradores(id) ON DELETE SET NULL;

-- ============================================================
-- FIN v1.1
-- ============================================================
