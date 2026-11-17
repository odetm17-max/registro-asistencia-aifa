-- CreateEnum
CREATE TYPE "TipoImportacionDetalle" AS ENUM ('CREADO', 'ACTUALIZADO');

-- CreateTable
CREATE TABLE "Importacion" (
    "id" TEXT NOT NULL,
    "fecha" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "adminId" TEXT,
    "total" INTEGER NOT NULL,
    "creados" INTEGER NOT NULL,
    "actualizados" INTEGER NOT NULL,
    "deshecha" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Importacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportacionDetalle" (
    "id" TEXT NOT NULL,
    "importacionId" TEXT NOT NULL,
    "numeroEmpleado" TEXT NOT NULL,
    "empleadoId" TEXT,
    "tipo" "TipoImportacionDetalle" NOT NULL,
    "datosAnteriores" JSONB,

    CONSTRAINT "ImportacionDetalle_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Importacion_createdAt_idx" ON "Importacion"("createdAt");

-- CreateIndex
CREATE INDEX "ImportacionDetalle_importacionId_idx" ON "ImportacionDetalle"("importacionId");

-- AddForeignKey
ALTER TABLE "ImportacionDetalle" ADD CONSTRAINT "ImportacionDetalle_importacionId_fkey" FOREIGN KEY ("importacionId") REFERENCES "Importacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
