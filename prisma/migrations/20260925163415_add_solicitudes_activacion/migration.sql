-- CreateEnum
CREATE TYPE "EstadoSolicitudActivacion" AS ENUM ('PENDIENTE', 'ATENDIDA', 'RECHAZADA');

-- CreateTable
CREATE TABLE "SolicitudActivacion" (
    "id" TEXT NOT NULL,
    "empleadoId" TEXT NOT NULL,
    "estado" "EstadoSolicitudActivacion" NOT NULL DEFAULT 'PENDIENTE',
    "fechaSolicitud" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fechaAtencion" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SolicitudActivacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SolicitudActivacion_estado_idx" ON "SolicitudActivacion"("estado");

-- CreateIndex
CREATE INDEX "SolicitudActivacion_empleadoId_idx" ON "SolicitudActivacion"("empleadoId");

-- AddForeignKey
ALTER TABLE "SolicitudActivacion" ADD CONSTRAINT "SolicitudActivacion_empleadoId_fkey" FOREIGN KEY ("empleadoId") REFERENCES "Empleado"("id") ON DELETE CASCADE ON UPDATE CASCADE;
