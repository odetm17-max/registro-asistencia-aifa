# syntax=docker/dockerfile:1
# ============================================================
# Frontend (Admin + Kiosco) servido por Nginx no privilegiado.
# Nginx es el ÚNICO punto de entrada HTTP/HTTPS: sirve los estáticos y hace
# proxy de /api hacia Express. El servicio facial NO se publica.
# Contexto de build: raíz del repositorio (ver docker-compose.yml)
# ============================================================

# ---------- Etapa 1: compilación (Vite, sin sourcemaps) ----------
FROM node:20-slim AS build
WORKDIR /app
ENV npm_config_update_notifier=false

COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package-lock.json ./frontend/
# Raíz: React, Vite, Tailwind, TypeScript. frontend/: tipos de vitest que usa tsc -b.
RUN npm ci --ignore-scripts --no-audit --no-fund \
 && npm ci --prefix frontend --ignore-scripts --no-audit --no-fund

COPY frontend ./frontend

# URLs públicas absolutas (se fijan al compilar; no son secretos). Cada app vive
# en su propio origen para no compartir almacenamiento del navegador.
ARG VITE_KIOSK_URL=http://kiosco.localhost/
ARG VITE_ADMIN_URL=http://admin.localhost/
ENV VITE_KIOSK_URL=${VITE_KIOSK_URL} \
    VITE_ADMIN_URL=${VITE_ADMIN_URL}

# vite.*.config.mjs: sourcemap: false + emptyOutDir: true
RUN npm run build \
 && ! find dist-admin dist-kiosk -name '*.map' | grep -q .

# ---------- Etapa 2: Nginx no privilegiado (uid 101, puertos 8080/8443) ----------
FROM nginxinc/nginx-unprivileged:1.28-alpine AS runtime

USER root
# openssl: certificado autofirmado temporal mientras no exista el de Let's Encrypt
RUN apk add --no-cache openssl \
 && rm -f /etc/nginx/conf.d/default.conf \
 && sed -i 's/^[[:space:]]*keepalive_timeout[[:space:]].*;/    keepalive_timeout 30s;/' /etc/nginx/nginx.conf \
 && mkdir -p /etc/nginx/autofirmado /etc/nginx/certs /var/www/certbot /etc/nginx/snippets \
 && chown -R 101:101 /etc/nginx/autofirmado /etc/nginx/conf.d \
 && chmod 0700 /etc/nginx/autofirmado

COPY frontend/nginx/templates/ /etc/nginx/templates/
COPY frontend/nginx/snippets/ /etc/nginx/snippets/
COPY --chmod=0755 frontend/nginx/05-certificados.envsh /docker-entrypoint.d/05-certificados.envsh

COPY --from=build /app/dist-kiosk /usr/share/nginx/html/kiosco
COPY --from=build /app/dist-admin /usr/share/nginx/html/admin

# Solo las variables AIFA_* se sustituyen en las plantillas ($host, $uri... quedan intactas)
ENV NGINX_ENVSUBST_FILTER=^AIFA_ \
    AIFA_KIOSK_HOST=kiosco.localhost \
    AIFA_ADMIN_HOST=admin.localhost \
    AIFA_HTTPS_REDIRECT=off

USER 101
EXPOSE 8080 8443

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/nginx-salud || exit 1
