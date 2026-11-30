# Despliegue en AWS Free Tier (EC2 + RDS) con Docker Compose

## Arquitectura

```
Internet ──80/443──► nginx (estáticos Admin/Kiosco + proxy /api)
                        │  red "edge"
                        ▼
                     backend (Express + Prisma, :3001 interno)
                        │  red "servicios"
                        ├──► facial (FastAPI + DeepFace, :8000 interno, X-Internal-Api-Key)
                        └──► PostgreSQL (Amazon RDS, o servicio `db` con --profile local-db)
```

- Solo **nginx** publica puertos. FastAPI no tiene ruta pública y Nginx no está en su red.
- Kiosco y Admin van en subdominios distintos (`kiosco.` y `admin.`), así no comparten almacenamiento del navegador.
- Volúmenes privados:
  - `uploads_data`: evidencias de asistencia.
  - `biometria_data`: fotos de referencia.
  - `nginx_certs` y `letsencrypt`: certificados TLS.

## 1. Recursos en AWS

1. **EC2:** `t3.micro` (o `t2.micro`) con Ubuntu Server 24.04 LTS y un disco gp3 de **30 GB** (el máximo de la capa gratuita). Asígnale una **IP elástica**.
2. **Security Group de EC2:**
   - entrada 22 solo desde tu IP, y 80 y 443 desde `0.0.0.0/0`;
   - **no** abras 3001, 8000 ni 5432.
3. **RDS PostgreSQL 16:** `db.t3.micro` o `db.t4g.micro`, 20 GB, *Public access = No*.
   - Su Security Group acepta 5432 **solo** desde el Security Group de la EC2.
   - Crea la base `asistencia_aifa`.
4. **DNS:** dos registros A que apunten a la IP elástica:
   - `kiosco.tu-dominio.com`
   - `admin.tu-dominio.com`

## 2. Preparar la instancia (Docker + swap)

```bash
# Docker Engine + plugin Compose + buildx
curl -fsSL https://get.docker.com -o get-docker.sh && sudo sh get-docker.sh
sudo usermod -aG docker "$USER" && newgrp docker

# Swap de 4 GB: DeepFace (Facenet512 + ONNX Runtime ~0.3–0.5 GB) y los builds no caben en 1 GB de RAM
sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-swappiness.conf && sudo sysctl --system
free -h   # debe mostrar Swap: 4.0Gi
```

## 3. Código y variables `.env`

```bash
git clone <URL-del-repositorio> registro-asistencia-aifa
cd registro-asistencia-aifa
cp .env.example .env
chmod 600 .env
# Genera cada secreto con:
docker run --rm node:20-slim node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

**Obligatorias.** Si falta alguna, Compose se detiene; en producción Express no arranca si son cortas:

| Variable | Valor |
|---|---|
| `DATABASE_URL` | `postgresql://USUARIO:CONTRASENA@<endpoint-rds>:5432/asistencia_aifa?schema=public&sslmode=require` (codifica en URL los caracteres especiales de la contraseña) |
| `JWT_SECRET` | aleatorio de 32 caracteres o más |
| `ADMIN_REGISTRO_CODIGO` | 12 caracteres o más; se entrega solo a quien pueda crear administradores |
| `AIFA_FACIAL_API_KEY` | aleatorio de 32 caracteres o más; Compose usa la **misma** clave en Express y en FastAPI |
| `AIFA_KIOSK_HOST` / `AIFA_ADMIN_HOST` | `kiosco.tu-dominio.com` / `admin.tu-dominio.com` |
| `AIFA_PUBLIC_SCHEME` | `https` |
| `AIFA_HTTPS_REDIRECT` | `on` |
| `ADMIN_USUARIO` / `ADMIN_PASSWORD` / `ADMIN_EMAIL` | SUPERADMIN inicial; el correo debe ser `@carga-aerea.com` |
| `LETSENCRYPT_EMAIL` | correo para avisos de vencimiento |

`TRUST_PROXY=1` es lo correcto con Nginx como único proxy. Si pones un ALB delante, usa `2`.

`.env.example` marca cada variable con su escenario (`[dev]`, `[docker]`, `[aws]`). Las de la sección 2 de esa plantilla (`NODE_ENV`, `PORT`, `UPLOADS_DIR`, `AIFA_FACIAL_URL`, `AIFA_FACIAL_DATA_DIR`, `DEEPFACE_HOME`, `VITE_*`) las fija `docker-compose.yml`, así que en el servidor se ignoran.

Si tu nomenclatura usa `DOMAIN_KIOSCO`, `DOMAIN_ADMIN` y `CERTBOT_EMAIL`, aquí se llaman `AIFA_KIOSK_HOST`, `AIFA_ADMIN_HOST` y `LETSENCRYPT_EMAIL`.

**Opcionales del reconocimiento facial** (Facenet512 + YuNet, distancia coseno):

| Variable | Defecto |
|---|---|
| `AIFA_FACIAL_UMBRAL_RECONOCIMIENTO` | `0.30` |
| `AIFA_FACIAL_UMBRAL_DUPLICADO` | `0.30` |
| `AIFA_FACIAL_MARGEN_AMBIGUEDAD` | `0.08` |

Cámbialos solo después de recalibrar con `docker compose exec facial python reindexar_embeddings.py --solo-calibrar`.

## 4. Construir y levantar

En 1 GB de RAM conviene construir **una imagen a la vez**. La del servicio facial descarga los pesos de Facenet512 (~90 MB) y YuNet, que quedan dentro de la imagen:

```bash
docker compose build backend
docker compose build facial
docker compose build nginx
docker compose up -d --build
docker compose ps          # los tres servicios deben quedar "healthy"
docker compose logs -f backend   # verás "Aplicando migraciones de Prisma (migrate deploy)..."
```

Si migras fotos biométricas enroladas con la versión anterior (VGG-Face), recalcula sus vectores una vez (sección 7):

```bash
docker compose exec facial python reindexar_embeddings.py
```

Crea el SUPERADMIN inicial (solo la primera vez):

```bash
docker compose exec backend node dist-server/prisma/seed.mjs
```

## 5. HTTPS con Let's Encrypt

La cámara del Kiosco (`getUserMedia`) **solo funciona en HTTPS**.

Al primer arranque Nginx usa un certificado autofirmado temporal para poder servir el reto HTTP-01. Para obtener el certificado real:

```bash
set -a; . ./.env; set +a      # carga AIFA_KIOSK_HOST, AIFA_ADMIN_HOST y LETSENCRYPT_EMAIL en el shell

docker compose --profile certbot run --rm certbot certonly \
  --webroot -w /var/www/certbot \
  -d "$AIFA_KIOSK_HOST" -d "$AIFA_ADMIN_HOST" \
  --cert-name aifa --email "$LETSENCRYPT_EMAIL" --agree-tos --no-eff-email \
  --deploy-hook /opt/aifa/copiar-certificados.sh

docker compose restart nginx  # al arrancar toma /etc/nginx/certs/{fullchain,privkey}.pem
```

**Renovación automática.** Certbot guarda el hook en la configuración de renovación. Agrega esta línea con `crontab -e`:

```cron
0 4 * * * cd /home/ubuntu/registro-asistencia-aifa && docker compose --profile certbot run --rm certbot renew --quiet && docker compose exec -T nginx nginx -s reload
```

## 6. Verificación rápida

```bash
curl -sI https://kiosco.tu-dominio.com | grep -iE 'strict-transport|x-frame|x-content-type|content-security|server:'
curl -s  https://kiosco.tu-dominio.com/api/health            # {"ok":true}
curl -s -o /dev/null -w '%{http_code}\n' https://admin.tu-dominio.com/api/empleados   # 401 sin JWT
curl -s -o /dev/null -w '%{http_code}\n' https://kiosco.tu-dominio.com/api/docs       # 404 (Swagger apagado)
curl -m 5 http://<ip-elastica>:8000/health   # debe FALLAR: FastAPI no está publicado
docker compose ps --format '{{.Service}} {{.Ports}}'   # solo nginx muestra 80/443
```

## 7. Migrar datos existentes (opcional)

Las fotos biométricas y las evidencias se copian a los volúmenes con el dueño correcto:

- uid 10001 para `facial`;
- uid 1000 para `backend`.

```bash
docker run --rm -v registro-asistencia-aifa_biometria_data:/dest -v "$PWD/data/biometria/fotos:/src:ro" \
  alpine sh -c 'mkdir -p /dest/fotos && cp -a /src/. /dest/fotos/ && chown -R 10001:10001 /dest'
docker run --rm -v registro-asistencia-aifa_uploads_data:/dest -v "$PWD/uploads:/src:ro" \
  alpine sh -c 'cp -a /src/. /dest/ && chown -R 1000:1000 /dest'
docker compose exec facial python reindexar_embeddings.py   # vectores Facenet512 de las fotos migradas
```

## 8. Operación

- **Actualizar:** `git pull && docker compose up -d --build && docker image prune -f`
- **Respaldos:**
  - activa los *automated backups* de RDS;
  - respalda los volúmenes `uploads_data` y `biometria_data`, por ejemplo con `docker run --rm -v <volumen>:/v -v "$PWD":/b alpine tar czf /b/<volumen>.tgz -C /v .`.
- **Logs:** se rotan a 3 × 10 MB por servicio. Consúltalos con `docker compose logs --since 1h <servicio>`.

## 9. Ejecutar en local con Docker

El `.env` de desarrollo (`npm run dev`) apunta a `localhost`, que dentro de un contenedor no sirve. Crea un `.env.docker` aparte (escenario `[docker]` de `.env.example`; ya está ignorado por git):

```env
AIFA_KIOSK_HOST=kiosco.localhost
AIFA_ADMIN_HOST=admin.localhost
AIFA_PUBLIC_SCHEME=http
AIFA_HTTPS_REDIRECT=off
POSTGRES_DB=asistencia_aifa
POSTGRES_USER=aifa
POSTGRES_PASSWORD=<aleatoria>
DATABASE_URL=postgresql://aifa:<la-misma>@db:5432/asistencia_aifa?schema=public
JWT_SECRET=<aleatorio>
ADMIN_REGISTRO_CODIGO=<aleatorio>
AIFA_FACIAL_API_KEY=<aleatorio>
ADMIN_USUARIO=admin
ADMIN_PASSWORD=<contraseña-inicial>
ADMIN_EMAIL=admin@carga-aerea.com
```

```bash
docker compose --env-file .env.docker --profile local-db up -d --build
docker compose --env-file .env.docker ps                                    # esperar "healthy"
docker compose --env-file .env.docker exec backend node dist-server/prisma/seed.mjs
docker compose --env-file .env.docker logs -f backend facial                # opcional
docker compose --env-file .env.docker --profile local-db down               # detener (los volúmenes se conservan)
```

La base del contenedor empieza vacía: los empleados y rostros se dan de alta de nuevo desde el Admin. Si en cambio apuntas a tu PostgreSQL local, que ya tiene rostros enrolados (ver abajo), copia sus fotos al volumen `biometria_data` (sección 7) y ejecuta `docker compose --env-file .env.docker exec facial python reindexar_embeddings.py`.

Después abre `http://kiosco.localhost` y `http://admin.localhost`. `*.localhost` resuelve a 127.0.0.1 y el navegador lo trata como origen seguro, así que la cámara funciona sin HTTPS.

Para usar tu PostgreSQL local en lugar del contenedor:

- quita `--profile local-db`;
- usa `DATABASE_URL=postgresql://...@host.docker.internal:5432/...`;
- PostgreSQL debe aceptar conexiones que no vienen de `localhost`. En `postgresql.conf` pon `listen_addresses = '*'` y en `pg_hba.conf` agrega una regla `scram-sha-256` para la red de Docker (por ejemplo `192.168.65.0/24`, o la que indique el error de conexión). Después reinicia el servicio.
