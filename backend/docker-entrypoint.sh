#!/bin/sh
# Entrypoint del backend: aplica migraciones pendientes y arranca Express.
# Si la migración falla, el contenedor termina (no se sirve con un esquema viejo).
set -eu

if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: DATABASE_URL no está definida." >&2
  exit 1
fi

if [ "${AIFA_SKIP_MIGRATIONS:-0}" != "1" ]; then
  echo "Aplicando migraciones de Prisma (migrate deploy)..."
  npx --no-install prisma migrate deploy
fi

exec "$@"
