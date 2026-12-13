# syntax=docker/dockerfile:1
# ============================================================
# Backend Express + Prisma — imagen de producción
# Contexto de build: raíz del repositorio (ver docker-compose.yml)
#   docker build -f backend/Dockerfile -t aifa-backend .
# ============================================================

# ---------- Etapa 1: dependencias, Prisma Client y bundle ----------
FROM node:20-slim AS build
WORKDIR /app
# OpenSSL: Prisma detecta la versión al generar el cliente (debian-openssl-3.0.x)
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    npm_config_update_notifier=false

COPY package.json package-lock.json ./
# --ignore-scripts: el postinstall de @prisma/client no encontraría aún el schema;
# el cliente se genera explícitamente más abajo.
RUN npm ci --ignore-scripts --no-audit --no-fund

COPY prisma.config.ts ./
COPY backend/prisma/schema.prisma backend/prisma/schema.prisma
COPY backend/prisma/migrations backend/prisma/migrations
COPY backend/prisma/seed.ts backend/prisma/seed.ts
COPY backend/server backend/server

# Bundle ESM del servidor y del seed (dependencias externas, sin tsx en runtime)
RUN npm run build:server

# Solo dependencias de producción (prisma CLI es dependencia: migrate deploy al iniciar).
# Después de podar: se descargan los engines de Linux (schema-engine para migrar,
# query engine para el cliente) y se genera Prisma Client. Así el contenedor no
# necesita descargar nada ni escribir en node_modules al arrancar.
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
 && npm rebuild @prisma/engines --no-audit --no-fund \
 && DATABASE_URL="postgresql://build:build@127.0.0.1:5432/asistencia_aifa" npx --no-install prisma generate \
 && npm cache clean --force

# ---------- Etapa 2: runtime mínimo, usuario no-root ----------
FROM node:20-slim AS runtime
# tzdata: zona America/Mexico_City para logs/fechas del proceso (los triggers de
# PostgreSQL calculan fecha/hora de asistencia). Node oficial trae ICU completo.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates tzdata \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    TZ=America/Mexico_City \
    PORT=3001 \
    UPLOADS_DIR=/var/lib/aifa/uploads \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    npm_config_update_notifier=false

WORKDIR /app
# Código propiedad de root (solo lectura para el usuario node)
COPY --from=build /app/package.json /app/prisma.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist-server ./dist-server
COPY --from=build /app/backend/prisma/schema.prisma ./backend/prisma/schema.prisma
COPY --from=build /app/backend/prisma/migrations ./backend/prisma/migrations
COPY --chmod=0755 backend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint-aifa

# Directorio PRIVADO de evidencias: el volumen nombrado hereda este dueño
RUN mkdir -p /var/lib/aifa/uploads/asistencias \
 && chown -R node:node /var/lib/aifa \
 && chmod 0700 /var/lib/aifa/uploads

USER node
EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["docker-entrypoint-aifa"]
CMD ["node", "dist-server/server/index.mjs"]
