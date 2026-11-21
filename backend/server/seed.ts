import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { PrismaClient } from '../src/generated/prisma/client.js'

const prisma = new PrismaClient()

async function main() {
  const empleados = [
    {
      numeroEmpleado: '12345',
      nombre: 'Empleado de Prueba',
      sede: 'Sede Central',
      area: 'Área de Prueba',
      estado: 'ACTIVO' as const,
      fechaRegistro: new Date('2026-01-15'),
    },
    {
      numeroEmpleado: '99999',
      nombre: 'Empleado Inactivo',
      sede: 'Sede Central',
      area: 'Área de Prueba',
      estado: 'INACTIVO' as const,
      fechaRegistro: new Date('2025-12-01'),
    },
  ]

  for (const e of empleados) {
    await prisma.empleado.upsert({
      where: { numeroEmpleado: e.numeroEmpleado },
      update: {
        nombre: e.nombre,
        sede: e.sede,
        area: e.area,
        estado: e.estado,
      },
      create: e,
    })
    console.log(`Upsert ${e.numeroEmpleado} ${e.estado}`)
  }

  const total = await prisma.empleado.count()
  console.log(`Total empleados: ${total}`)

  // Administrador: la credencial inicial viene de variables de entorno.
  // Si el administrador ya existe no se modifica ni se vuelve a imponer la contraseña.
  const adminUsuario = (process.env.ADMIN_USUARIO || '').trim() || 'admin'
  const adminPassword = process.env.ADMIN_PASSWORD
  const existing = await prisma.administrador.findUnique({ where: { usuario: adminUsuario } })
  if (existing) {
    console.log(`Administrador ya existe: ${adminUsuario} (no se modifico la contrasena)`)
  } else {
    if (!adminPassword) {
      throw new Error(`No existe el administrador "${adminUsuario}" y falta ADMIN_PASSWORD en .env. No se puede crear.`)
    }
    const hash = await bcrypt.hash(adminPassword, 10)
    await prisma.administrador.create({
      data: { usuario: adminUsuario, passwordHash: hash },
    })
    console.log(`Administrador creado: ${adminUsuario}`)
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
