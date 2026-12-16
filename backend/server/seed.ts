// Legacy seed. No está referenciado por los scripts activos ni por Docker.
// El proceso vigente es backend/prisma/seed.ts y usa el esquema Prisma actual.
throw new Error(
  'backend/server/seed.ts es legado e incompatible. Use "npm run seed" para ejecutar backend/prisma/seed.ts.',
)
