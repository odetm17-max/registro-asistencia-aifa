/*
  Warnings:

  - You are about to drop the column `correo` on the `Empleado` table. All the data in the column will be lost.
  - You are about to drop the column `telefono` on the `Empleado` table. All the data in the column will be lost.
  - Added the required column `sede` to the `Empleado` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "Empleado" DROP COLUMN "correo",
DROP COLUMN "telefono",
ADD COLUMN     "sede" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "Empleado_sede_idx" ON "Empleado"("sede");
