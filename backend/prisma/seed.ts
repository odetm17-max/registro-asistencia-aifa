import 'dotenv/config'
import bcrypt from 'bcryptjs'
import { PrismaClient, RolAdmin } from '@prisma/client'
import { ADMIN_EMAIL_DOMAIN, validarEmailAdmin } from '../server/validaciones.js'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Iniciando seed de la base de datos v1.1...')

  // 1. Administrador inicial (SUPERADMIN)
  const adminUsername = (process.env.ADMIN_USUARIO || '').trim() || 'admin'
  const adminPassword = process.env.ADMIN_PASSWORD || 'Admin123!'
  const passwordHash = await bcrypt.hash(adminPassword, 10)
  // Correo corporativo del SUPERADMIN (obligatorio @carga-aerea.com)
  const emailConfigurado = (process.env.ADMIN_EMAIL || '').trim() || `${adminUsername.toLowerCase()}@${ADMIN_EMAIL_DOMAIN}`
  const emailValido = validarEmailAdmin(emailConfigurado)
  if (!emailValido.ok) throw new Error(`ADMIN_EMAIL no válido: ${emailValido.mensaje}`)
  const adminEmail = emailValido.valor
  const emailEnUso = await prisma.administrador.findUnique({
    where: { email: adminEmail },
    select: { username: true },
  })
  const emailLibre = !emailEnUso || emailEnUso.username === adminUsername

  const admin = await prisma.administrador.upsert({
    where: { username: adminUsername },
    update: {
      rol: RolAdmin.SUPERADMIN,
      activo: true,
    },
    create: {
      username: adminUsername,
      passwordHash,
      nombre: 'Administrador General AIFA',
      rol: RolAdmin.SUPERADMIN,
      activo: true,
      // Con la contraseña por defecto (sin ADMIN_PASSWORD) se obliga a cambiarla al entrar
      debeCambiarPassword: !process.env.ADMIN_PASSWORD,
      email: emailLibre ? adminEmail : null,
    },
  })
  // Cuenta existente: solo se asigna el correo si aún no tiene uno (nunca se sobrescribe)
  if (!admin.email && emailLibre) {
    await prisma.administrador.update({ where: { id: admin.id }, data: { email: adminEmail } })
    admin.email = adminEmail
  }
  if (!emailLibre) {
    console.warn(`⚠️  ${adminEmail} ya pertenece a "${emailEnUso?.username}"; no se asignó al SUPERADMIN.`)
  } else if (admin.email && !admin.email.endsWith(`@${ADMIN_EMAIL_DOMAIN}`)) {
    console.warn(`⚠️  El SUPERADMIN conserva un correo fuera de @${ADMIN_EMAIL_DOMAIN}: ${admin.email}. Corríjalo en Configuración → Administradores.`)
  }
  console.log(`✅ Administrador SUPERADMIN listo: ${admin.username} · ${admin.email ?? 'sin correo'} (id: ${admin.id})`)

  // 2. Catálogo de Sedes (cat_sedes)
  const sedesData = [
    {
      nombre: 'Aeropuerto Internacional Felipe Ángeles (AIFA)',
      descripcion: 'Sede principal del Aeropuerto Internacional Felipe Ángeles (AIFA)',
      activa: true,
    },
  ]

  for (const sede of sedesData) {
    const res = await prisma.catSede.upsert({
      where: { nombre: sede.nombre },
      update: {
        descripcion: sede.descripcion,
        activa: sede.activa,
      },
      create: sede,
    })
    console.log(`✅ Sede lista: ${res.nombre}`)
  }

  // 3. Catálogo de Áreas (cat_areas)
  const areasData = [
    {
      nombre: 'Tráfico aéreo',
      descripcion: 'Control y coordinación del tráfico aéreo',
      activa: true,
    },
    {
      nombre: 'Alta de clientes',
      descripcion: 'Registro y alta de clientes',
      activa: true,
    },
    {
      nombre: 'Jurídico',
      descripcion: 'Asesoría y asuntos jurídicos',
      activa: true,
    },
    {
      nombre: 'Recursos Humanos',
      descripcion: 'Gestión del personal',
      activa: true,
    },
    {
      nombre: 'Sistemas',
      descripcion: 'Tecnologías de la Información y Comunicaciones',
      activa: true,
    },
    {
      nombre: 'Contabilidad',
      descripcion: 'Registro y control contable',
      activa: true,
    },
    {
      nombre: 'Calidad',
      descripcion: 'Control y gestión de la calidad',
      activa: true,
    },
  ]

  for (const area of areasData) {
    const res = await prisma.catArea.upsert({
      where: { nombre: area.nombre },
      update: {
        descripcion: area.descripcion,
        activa: area.activa,
      },
      create: area,
    })
    console.log(`✅ Área lista: ${res.nombre}`)
  }

  // 4. Catálogo de Turnos (cat_turnos)
  const turnosData = [
    {
      nombre: 'Matutino 06:00–14:00',
      horaEntrada: new Date('1970-01-01T06:00:00.000Z'),
      horaSalida: new Date('1970-01-01T14:00:00.000Z'),
      toleranciaMinutos: 10,
      activo: true,
    },
    {
      nombre: 'Vespertino 14:00–22:00',
      horaEntrada: new Date('1970-01-01T14:00:00.000Z'),
      horaSalida: new Date('1970-01-01T22:00:00.000Z'),
      toleranciaMinutos: 10,
      activo: true,
    },
  ]

  for (const turno of turnosData) {
    const res = await prisma.catTurno.upsert({
      where: { nombre: turno.nombre },
      update: {
        horaEntrada: turno.horaEntrada,
        horaSalida: turno.horaSalida,
        toleranciaMinutos: turno.toleranciaMinutos,
        activo: turno.activo,
      },
      create: turno,
    })
    console.log(`✅ Turno listo: ${res.nombre} (Tolerancia: ${res.toleranciaMinutos} min)`)
  }

  console.log('🎉 Seed completado exitosamente.')
}

main()
  .catch((e) => {
    console.error('❌ Error ejecutando seed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })

