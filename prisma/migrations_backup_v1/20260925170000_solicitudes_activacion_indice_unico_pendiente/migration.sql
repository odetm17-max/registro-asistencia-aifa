-- Un empleado no puede tener mas de una solicitud de activacion PENDIENTE.
-- Prisma no puede expresar indices parciales en el schema, asi que se crea con SQL.
-- Es la garantia real (a nivel BD) contra dos solicitudes PENDIENTE concurrentes;
-- la validacion previa con findFirst se mantiene como respuesta rapida y legible.
CREATE UNIQUE INDEX "SolicitudActivacion_pendiente_unico"
ON "SolicitudActivacion" ("empleadoId") WHERE estado = 'PENDIENTE';
