# Registro de Asistencia AIFA

Sistema web para administrar el padrón de empleados y registrar la asistencia del personal de **Carga Aérea Consolidada, S. A. de C. V.** en el Aeropuerto Internacional Felipe Ángeles (AIFA).

El proyecto separa sus funciones principales en dos aplicaciones web:

- **Módulo Administrativo:** gestión de empleados, consulta de asistencias, estadísticas, reportes, exportación a Excel y administración de cuentas.
- **Módulo Kiosco:** captura mediante cámara, reconocimiento facial, validación de la secuencia de marcaje y registro de evidencia fotográfica.

El backend Express/Prisma concentra las reglas de negocio y la persistencia en PostgreSQL. El servicio FastAPI ejecuta detección y reconocimiento facial y accede directamente a la información biométrica mediante psycopg.

## Contenido

1. [Características](#1-características)
2. [Stack tecnológico](#2-stack-tecnológico)
3. [Arquitectura](#3-arquitectura)
4. [Prerrequisitos](#4-prerrequisitos)
5. [Configuración inicial](#5-configuración-inicial)
6. [Ejecución local](#6-ejecución-local)
7. [Base de datos](#7-base-de-datos)
8. [Reconocimiento facial](#8-reconocimiento-facial)
9. [Módulo Administrativo](#9-módulo-administrativo)
10. [Módulo Kiosco](#10-módulo-kiosco)
11. [Flujo de asistencia](#11-flujo-de-asistencia)
12. [Reportes y exportación](#12-reportes-y-exportación)
13. [Docker y despliegue](#13-docker-y-despliegue)
14. [Seguridad](#14-seguridad)
15. [Estructura del proyecto](#15-estructura-del-proyecto)
16. [Pruebas](#16-pruebas)
17. [Comandos principales](#17-comandos-principales)
18. [Despliegue](#18-despliegue)
19. [Información académica](#19-información-académica)

## 1. Características

### Módulo Administrativo

- Inicio de sesión administrativo.
- Gestión de empleados: alta, consulta, edición y baja lógica.
- Administración de sedes, áreas y turnos.
- Enrolamiento de referencias faciales.
- Consulta de asistencias con filtros por fecha, empleado, sede, área y tipo.
- Resumen estadístico y indicadores.
- Corrección y eliminación de marcajes con auditoría.
- Generación y exportación de reportes a Excel.
- Gestión de cuentas administrativas, correo corporativo y contraseña temporal.

### Módulo Kiosco

- Captura de imágenes desde la cámara.
- Confirmación visual del resultado del reconocimiento.
- Identificación automática del empleado.
- Validación de la secuencia diaria.
- Registro de entrada, salida a comer, regreso de comida y salida.
- Captura y almacenamiento privado de evidencia fotográfica.

## 2. Stack tecnológico

| Componente | Tecnología real |
| --- | --- |
| Interfaz web | React 19, TypeScript, Vite |
| Administrador | React y Vite desde `frontend/src/admin/` |
| Kiosco | React y Vite desde `frontend/src/kiosk/` |
| Estilos | CSS y Tailwind CSS |
| Backend | Node.js 20, Express 5, TypeScript |
| API de reconocimiento | Python 3.12, FastAPI y Uvicorn |
| Visión por computadora | DeepFace, YuNet y FaceNet512 |
| Base de datos | PostgreSQL 16 en Docker o PostgreSQL 14+ en PostgreSQL local/RDS |
| Acceso a datos | Prisma ORM en Express y psycopg en FastAPI |
| Autenticación | bcryptjs y JSON Web Tokens |
| Reportes | XLSX |
| Contenedores | Docker y Docker Compose |
| Servidor web | Nginx no privilegiado |
| HTTPS | Let's Encrypt y Certbot |
| Infraestructura documentada | Amazon EC2, Amazon RDS y DuckDNS |

Las versiones de paquetes deben comprobarse en los archivos `package.json` y `requirements.txt`. El repositorio no fija una licencia pública.

## 3. Arquitectura

```text
Navegador Administrativo ─┐
                          ├──► Nginx ──► Express/Prisma ──► PostgreSQL
Navegador Kiosco ────────┘                    │
                                               └──► FastAPI/YuNet/FaceNet512
                                                         │
                                                         └──► PostgreSQL
```

- Nginx recibe el tráfico externo y entrega los bundles estáticos.
- Express procesa autenticación, reglas de negocio, empleados, asistencias y reportes.
- FastAPI analiza las imágenes faciales y consulta/actualiza datos biométricos.
- PostgreSQL conserva los datos estructurados.
- Las fotografías de asistencia se guardan fuera de PostgreSQL.
- Las fotografías biométricas y sus metadatos se conservan en el volumen correspondiente.

## 4. Prerrequisitos

### Desarrollo local

- Node.js 20 o una versión compatible.
- npm.
- PostgreSQL accesible mediante `DATABASE_URL`.
- Python 3.12 para ejecutar el entorno facial con la configuración Docker.
- Navegador con acceso a cámara.

Para obtener acceso a cámara desde el navegador:

- Usa `localhost` con HTTPS o HTTP seguro según la configuración.
- En un dispositivo remoto, utiliza HTTPS.

### Docker

- Docker Engine.
- Docker Compose.
- Permisos para ejecutar Docker y administrar volúmenes locales.

El repositorio usa PostgreSQL 16 en Docker Compose mediante el perfil `local-db`. AWS se documenta con Amazon RDS PostgreSQL 16.

## 5. Configuración inicial

### 5.1 Dependencias

Desde la raíz:

```bash
npm install
```

Las dependencias del frontend están dentro de un manifiesto independiente:

```bash
cd frontend
npm install
cd ..
```

El Dockerfile frontend instala también las dependencias de la raíz y de `frontend/`.

### 5.2 Variables de entorno

No uses valores reales de producción en el repositorio.

```bash
cp .env.example .env
```

En PowerShell:

```powershell
Copy-Item .env.example .env
```

Consulta `.env.example` para conocer las variables disponibles. Las principales son:

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Conexión Prisma y FastAPI a PostgreSQL |
| `JWT_SECRET` | Firma de sesiones administrativas |
| `ADMIN_REGISTRO_CODIGO` | Código para crear cuentas administrativas |
| `AIFA_FACIAL_API_KEY` | Clave compartida Express-FastAPI |
| `AIFA_FACIAL_URL` | URL interna del servicio facial |
| `UPLOADS_DIR` | Directorio privado de evidencias |
| `AIFA_FACIAL_DATA_DIR` | Directorio de datos biométricos |
| `ADMIN_USUARIO` | Usuario inicial del seed |
| `ADMIN_PASSWORD` | Contraseña inicial del seed |
| `ADMIN_EMAIL` | Correo inicial del administrador |

La plantilla `.env.example` contiene además variables para Docker, dominios, HTTPS, límites de marcaje y umbrales de reconocimiento. No publiques secretos reales.

### 5.3 Dependencias Python

Desde la raíz:

```bash
python -m venv servicio-reconocimiento-facial/.venv
```

Instala las dependencias:

```bash
servicio-reconocimiento-facial/.venv/bin/python -m pip install -r servicio-reconocimiento-facial/requirements.txt
```

En Windows PowerShell:

```powershell
.\servicio-reconocimiento-facial\.venv\Scripts\python.exe -m pip install -r servicio-reconocimiento-facial\requirements.txt
```

El entorno Docker usa Python 3.12 y `requirements.txt`, que declara DeepFace `0.0.105`, FastAPI, Uvicorn, multipart, dotenv y psycopg.

### 5.4 Prisma

El esquema está en `backend/prisma/schema.prisma`. Después de configurar `DATABASE_URL`:

```bash
npm run prisma:generate
npm run prisma:migrate
```

`prisma migrate dev` puede crear y aplicar cambios en una base de desarrollo. No lo ejecutes contra producción sin revisar la migración.

El Docker backend ejecuta:

```bash
npx prisma migrate deploy
```

mediante `backend/docker-entrypoint.sh` antes de iniciar Express.

### 5.5 Seed inicial

El seed activo está en `backend/prisma/seed.ts`. Crea o actualiza el SUPERADMIN inicial y los catálogos básicos:

```bash
npm run seed
```

El seed debe ejecutarse con `ADMIN_USUARIO`, `ADMIN_PASSWORD` y `ADMIN_EMAIL` configurados cuando corresponda. No crea empleados de prueba.

En Docker:

```bash
docker compose exec backend node dist-server/prisma/seed.mjs
```

## 6. Ejecución local

### PostgreSQL local

Puedes instalar PostgreSQL localmente y asignar `DATABASE_URL` a la base correspondiente. La aplicación utiliza el esquema `public`.

Ejemplo de estructura no sensible:

```text
postgresql://USUARIO@localhost:5432/registro_aifa?schema=public
```

No incluya credenciales reales.

### Backend Express

Desde la raíz:

```bash
npm run server
```

También puedes usar:

```bash
npm run dev:server
```

Express utiliza el puerto `3001` por defecto.

### Panel Administrativo

Desde la raíz:

```bash
npm run dev:admin
```

Vite Admin usa el puerto `5173`.

### Módulo Kiosco

Desde la raíz:

```bash
npm run dev:kiosk
```

Vite Kiosco usa el puerto `5174`.

### Ejecutar backend y frontends juntos

Backend más Admin:

```bash
npm run dev
```

Backend, Admin y Kiosco:

```bash
npm run dev:all
```

### Servicio FastAPI

Desde la raíz con el entorno virtual:

```bash
servicio-reconocimiento-facial/.venv/bin/python -m uvicorn app:app --app-dir servicio-reconocimiento-facial --host 127.0.0.1 --port 8000
```

En Windows:

```powershell
.\servicio-reconocimiento-facial\.venv\Scripts\python.exe -m uvicorn app:app --app-dir servicio-reconocimiento-facial --host 127.0.0.1 --port 8000
```

FastAPI usa el puerto `8000` localmente.

## 7. Base de datos

### Modelos vigentes

El esquema Prisma contiene nueve modelos:

| Modelo | Propósito |
| --- | --- |
| `CatSede` | Catálogo de sedes |
| `CatArea` | Catálogo de áreas |
| `CatTurno` | Catálogo de horarios y tolerancias |
| `Empleado` | Padrón de empleados |
| `Administrador` | Cuentas administrativas |
| `BiometriaEmpleado` | Descriptor y referencias faciales |
| `Asistencia` | Eventos de asistencia |
| `Fotografia` | Referencia a evidencia fotográfica |
| `AuditoriaLog` | Registro de acciones administrativas |

Enumeraciones vigentes:

- `EstadoEmpleado`
- `TipoAsistencia`
- `EstatusPuntualidad`
- `RolAdmin`

`CargaMasiva` ya no forma parte del esquema Prisma vigente. La migración `20261216000000_remove_cargas_masivas` fue ejecutada satisfactoriamente en la base de datos local `registro_aifa`, donde retiró la tabla `cargas_masivas` y el enum `estado_carga`. Esta afirmación corresponde únicamente al entorno local; no confirma su aplicación en AWS ni en otros entornos.

Las migraciones históricas pueden conservar referencias a estructuras anteriores, como parte del historial de evolución del proyecto.

`Empleado.numeroEmpleado` es la clave primaria. `BiometriaEmpleado.numeroEmpleado` es clave primaria y clave foránea hacia el empleado, por lo que mantiene una relación uno a uno. Un empleado puede existir sin registro biométrico.

Las fotos de asistencia se representan mediante `rutaReferencia`; el archivo se almacena fuera de PostgreSQL. `faceDescriptor` y `fotosReferencia` se almacenan como datos JSON dentro de PostgreSQL.

### Trigger de asistencia

La migración crea `trigger_calc_asistencia_fecha_hora` para derivar `fecha` y `hora` a partir de `timestamp` usando `America/Mexico_City`.

Express no envía `fecha` ni `hora` al crear una asistencia. La base calcula esos campos mediante el trigger.

## 8. Reconocimiento facial

### Componentes

- **YuNet:** detecta rostros en las imágenes.
- **FaceNet512:** genera representaciones numéricas faciales.
- **FastAPI:** expone las operaciones de detección y reconocimiento.
- **psycopg:** permite a FastAPI consultar y actualizar PostgreSQL.
- **Express:** recibe las solicitudes web y envía las imágenes al servicio facial mediante HTTP interno.

### Enrolamiento

El administrador inicia el enrolamiento desde el panel.

1. Express genera un token temporal ligado al empleado y al administrador.
2. El kiosco recibe el token y captura una o varias fotografías.
3. FastAPI valida el rostro y detecta posibles duplicados.
4. Se almacenan las referencias y el descriptor biométrico.

### Reconocimiento durante el marcaje

1. El kiosco captura el rostro.
2. Express valida la imagen.
3. Express comunica la imagen a FastAPI.
4. FastAPI compara el rostro con las representaciones registradas.
5. Express usa el número reconocido para aplicar las reglas de asistencia.

El navegador no llama directamente al servicio FastAPI. La comunicación interna se protege con una clave compartida mediante `X-Internal-Api-Key`.

## 9. Módulo Administrativo

Las funciones disponibles incluyen:

- Inicio de sesión.
- Consulta y modificación de empleados.
- Alta y baja lógica.
- Gestión de sede, área y turno.
- Enrolamiento biométrico.
- Consulta de asistencias.
- Filtros por fecha, empleado, sede, área y tipo de movimiento.
- Corrección y eliminación controlada de marcajes.
- Indicadores del día.
- Exportación de reportes a Excel.
- Administración de cuentas administrativas.

Las rutas protegidas utilizan JWT. Las operaciones sensibles vuelven a validar el estado de la cuenta en PostgreSQL.

## 10. Módulo Kiosco

El kiosco:

- Solicita acceso a la cámara.
- Captura imágenes JPEG.
- Envía la fotografía al backend.
- Muestra el empleado identificado.
- Reporta la secuencia esperada.
- Confirma o rechaza el registro.
- Permite mostrar el siguiente movimiento requerido.

El kiosco no recibe un número manual para asociar el rostro con el empleado. La identificación proviene del servicio facial.

## 11. Flujo de asistencia

La secuencia diaria es:

1. Entrada.
2. Salida a comer.
3. Regreso de comida.
4. Salida.

Durante el flujo:

- La foto se valida en Express.
- El rostro se compara en FastAPI.
- Se valida el estado del empleado.
- Se verifica la secuencia de movimientos.
- Se calcula la puntualidad cuando corresponde.
- Se abre una transacción Prisma.
- Se crean `Asistencia` y `Fotografia`.
- PostgreSQL calcula fecha y hora mediante el trigger.

El intervalo mínimo entre marcajes consecutivos es configurable. El backend también aplica límites de solicitudes por IP.

## 12. Reportes y exportación

El reportador administrativo permite:

- Filtrar por fecha exacta o rango.
- Filtrar por mes.
- Buscar por número o nombre de empleado.
- Filtrar por sede, área y tipo de movimiento.
- Consultar evidencia fotográfica.
- Corregir o eliminar marcajes con motivo.
- Exportar asistencias a Excel.

La exportación se realiza desde Express mediante la biblioteca XLSX.

## 13. Docker

### Docker Compose

El archivo `docker-compose.yml` define:

- `nginx`: punto público HTTP/HTTPS.
- `backend`: Express y Prisma.
- `facial`: FastAPI.
- `db`: PostgreSQL opcional con perfil `local-db`.
- `certbot`: renovación bajo perfil.

Redes:

- `edge`: Nginx y backend.
- `servicios`: backend, facial y PostgreSQL.

Volúmenes:

- `uploads_data`: evidencias.
- `biometria_data`: referencias biométricas.
- `db_data`: PostgreSQL local opcional.
- `nginx_certs`: certificados utilizados por Nginx.
- `letsencrypt`: estado de Certbot.

### Ejecución local con Docker

Ejemplo:

```bash
docker compose --env-file .env.docker --profile local-db up -d --build
docker compose --env-file .env.docker ps
```

El backend aplica las migraciones al iniciar mediante `migrate deploy`.

## 14. Seguridad

- Contraseñas administrativas protegidas con bcryptjs.
- Sesiones administrativas mediante JWT.
- Permisos diferenciados entre `SUPERADMIN` y `ADMIN`.
- Clave compartida para llamadas internas Express-FastAPI.
- Evidencias almacenadas fuera de los directorios públicos.
- Archivos cargados validados por tipo y tamaño.
- Límites de intentos en el kiosco.
- Proxy único mediante Nginx.
- FastAPI no expuesto públicamente en Docker.
- CORS limitado a orígenes configurados.
- PostgreSQL protegido mediante credenciales y reglas de red.
- HTTPS recomendado y obligatorio para la cámara en sitios remotos.

Un navegador puede conservar el JWT en Web Storage dependiendo de la implementación del frontend. La seguridad exige además TLS, secretos adecuados y reglas de red restrictivas.

## 15. Estructura del proyecto

```text
.
├── backend/
│   ├── Dockerfile
│   ├── docker-entrypoint.sh
│   ├── package.json
│   ├── prisma/
│   │   ├── migrations/
│   │   │   └── 20261216000000_remove_cargas_masivas/
│   │   ├── migrations_backup_v1/
│   │   ├── database.sql
│   │   ├── schema.prisma
│   │   └── seed.ts
│   ├── scripts/
│   └── server/
│       ├── index.ts
│       ├── fechas.ts
│       ├── imagenes.ts
│       ├── puntualidad.ts
│       ├── servicioFacial.ts
│       ├── tokensEnrolamiento.ts
│       └── *.spec.ts
├── frontend/
│   ├── Dockerfile
│   ├── index.html
│   ├── kiosk.html
│   ├── package.json
│   ├── vite.admin.config.mjs
│   ├── vite.kiosk.config.mjs
│   ├── certs/
│   ├── nginx/
│   ├── public/
│   └── src/
│       ├── admin/
│       ├── kiosk/
│       ├── components/
│       ├── hooks/
│       ├── services/
│       ├── types/
│       ├── utils/
│       └── assets/
├── servicio-reconocimiento-facial/
│   ├── app.py
│   ├── reindexar_embeddings.py
│   ├── requirements.txt
│   ├── test_biometric_duplicates.py
│   └── Dockerfile
├── deploy/
│   └── certbot/
│       └── copiar-certificados.sh
├── dist-admin/
├── dist-kiosk/
├── dist-server/
├── docs/
├── documentacion/
├── tests/
├── .env.example
├── docker-compose.yml
├── DESPLIEGUE_AWS.md
├── package.json
├── package-lock.json
├── prisma.config.ts
├── serve.cjs
└── tsconfig.json
```

Los directorios `dist-admin`, `dist-kiosk` y `dist-server` contienen artefactos compilados. No representan el código fuente principal.

## 16. Pruebas

### Backend

Desde la raíz:

```bash
npm run test:backend
```

Incluye pruebas para imágenes, puntualidad, tokens de enrolamiento, validaciones, seguridad y comunicación con FastAPI.

### Frontend

Desde `frontend/`:

```bash
npm test
npm run typecheck
```

Las pruebas Vitest deben ejecutarse después de instalar las dependencias del paquete frontend.

### Python

El repositorio incluye `test_biometric_duplicates.py`. Debe ejecutarse contra un entorno de pruebas que no modifique datos reales.

No ejecutes scripts bajo `backend/scripts/` contra producción. Algunos pueden crear o eliminar registros de prueba.

## 17. Comandos principales

| Propósito | Comando |
| --- | --- |
| Instalar dependencias raíz | `npm install` |
| Instalar frontend | `cd frontend && npm install` |
| Backend, Admin y Kiosco | `npm run dev:all` |
| Backend solamente | `npm run server` |
| Admin solamente | `npm run dev:admin` |
| Kiosco solamente | `npm run dev:kiosk` |
| Generar Prisma Client | `npm run prisma:generate` |
| Aplicar migraciones de desarrollo | `npm run prisma:migrate` |
| Ejecutar seed activo | `npm run seed` |
| Ejecutar pruebas backend | `npm run test:backend` |
| Construir frontends | `npm run build` |
| Construir backend | `npm run build:server` |
| Ejecutar Docker con PostgreSQL local | `docker compose --env-file .env.docker --profile local-db up -d --build` |

No uses `prisma migrate reset` ni `prisma db push` como parte de una operación normal de actualización. No ejecutes seeds en producción sin revisar el entorno y las variables.

## 18. Despliegue

### 18.1 Arquitectura de despliegue

El despliegue utiliza Docker Compose para ejecutar los componentes principales. Nginx se utiliza como punto público de entrada y entrega los módulos Administrativo y Kiosco, además de dirigir las solicitudes `/api` hacia el backend Express.

Express concentra las operaciones administrativas, el manejo de asistencias y la integración Prisma con PostgreSQL. El servicio FastAPI se mantiene separado y procesa la detección y el reconocimiento facial, accediendo a PostgreSQL mediante psycopg. PostgreSQL, Express y FastAPI permanecen como servicios internos dentro de la arquitectura Docker.

### 18.2 Despliegue realizado en AWS

El sistema fue desplegado en AWS y se utilizó DuckDNS para disponer de un dominio de acceso. Este despliegue se probó desde dispositivos diferentes:

- El módulo Kiosco fue accedido desde una tablet.
- El módulo Administrativo fue accedido desde una computadora portátil.
- Ambos módulos fueron utilizados mediante el dominio configurado con DuckDNS.
- El reconocimiento facial fue probado y se confirmó que funciona correctamente.

La instalación se realizó como una implementación comprobada, no como una arquitectura propuesta o una actividad pendiente. El README no incluye direcciones IP, nombres de instancias, costos ni configuraciones adicionales que no estén documentadas.

### 18.3 Guía técnica de despliegue

El archivo `DESPLIEGUE_AWS.md` contiene la documentación técnica y los pasos de referencia para configurar y reproducir el despliegue con Docker Compose, Nginx, Let's Encrypt y Certbot.

Esta guía describe procedimientos técnicos. Es independiente de la evidencia del despliegue realizado en AWS y no sustituye la verificación directa de los recursos, dominios y certificados utilizados.

## 19. Información académica

**Institución:** Universidad Politécnica de Texcoco (UPTEX).

**Programa educativo:** Ingeniería en Tecnologías de la Información e Innovación Digital, con TSU en Infraestructura de Redes Digitales.

**Proyecto:** Sistema Web de Registro y Control de Asistencia AIFA.

**Empresa:** Carga Aérea Consolidada, S. A. de C. V.

**Ubicación:** Aeropuerto Internacional Felipe Ángeles (AIFA).

**Área de aplicación:** Administración y control de asistencia del personal.
