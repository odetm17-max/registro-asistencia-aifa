# Registro de Asistencia AIFA

## 1. Descripción y objetivo

Sistema web interno para administrar el padrón de empleados y registrar sus jornadas laborales mediante reconocimiento facial. El proyecto separa la operación administrativa del punto de marcaje: el panel gestiona información y reportes, mientras el kiosco captura la fotografía del empleado. Una API Express aplica las reglas de negocio y coordina la persistencia; un servicio FastAPI analiza rostros; PostgreSQL guarda los datos estructurados.

El sistema busca concentrar los marcajes de asistencia, conservar evidencia fotográfica asociada y facilitar la consulta administrativa. La jornada admite los eventos en este orden:

```text
ENTRADA → SALIDA_A_COMER → REGRESO_DE_COMIDA → SALIDA
```

Cada marcaje requiere una fotografía. La identidad se obtiene a partir del rostro; el kiosco no permite seleccionar a qué empleado registrar usando un número introducido en pantalla. El reconocimiento facial sirve como mecanismo de identificación configurado por el proyecto y puede fallar o devolver una identidad no reconocida; no debe considerarse infalible.

La aplicación usa `America/Mexico_City` para las fechas y horas de asistencia.

### Estado de las funcionalidades

| Estado | Alcance actual |
| --- | --- |
| **Implementado en el código** | Inicio de sesión administrativo; gestión de empleados; consulta de catálogos para asignar sede, área y turno; panel de resumen; reportes, filtros, paginación y exportación de asistencias a Excel; evidencia fotográfica; corrección y eliminación auditada de marcajes; reconocimiento facial y enrolamiento iniciado por un administrador; secuencia de asistencia. |
| **Parcial / residual** | Existe `POST /api/empleados/importar` en Express y el modelo `CargaMasiva`, pero no hay una opción de importación en el panel administrativo. Su presencia en el backend no significa que sea una función disponible en la interfaz. |
| **Pendiente o no disponible como función actual** | Importación de empleados desde la interfaz; deshacer importaciones; solicitudes de activación de empleados; registro público de empleados; cálculo de excedentes por una comida mayor a 60 minutos. |
| **Obsoleto o fuera del alcance vigente** | Migraciones de respaldo y scripts antiguos relacionados con solicitudes de activación, importación/deshacer o supuestos de registro sin fotografía. Los modelos `SolicitudActivacion`, `Importacion` e `ImportacionDetalle` que aparecen en artefactos generados antiguos no pertenecen al esquema Prisma vigente. |

La existencia de código no demuestra que un entorno concreto esté configurado ni que el flujo integral haya sido validado en producción. Esta documentación no afirma que el reconocimiento facial, las pruebas o el despliegue AWS estén verificados en operación.

## 2. Stack tecnológico

| Área | Tecnologías y versiones declaradas |
| --- | --- |
| Panel administrativo y kiosco | React y React DOM `^19.0.0` están declarados en el paquete raíz; `frontend/package.json` no vuelve a declararlos. TypeScript `~5.7.2` también está en la raíz. Vite `^6.0.7` se declara en la raíz y Vite `6.4.6` en `frontend/package.json`; son manifiestos separados. React Router DOM `^7.18.4` está declarado en la raíz, pero no se encontró uso en el código del panel. |
| Kiosco | Aplicación React independiente dentro de `frontend/`, compilada con otra configuración de Vite y entrada `frontend/kiosk.html`. |
| Backend | Node.js (la imagen Docker utiliza Node 20), Express `^5.2.1`, TypeScript y `tsx ^4.23.15`. |
| Reconocimiento facial | Python `3.12` en Docker; FastAPI y Uvicorn sin versión fijada en `requirements.txt`; DeepFace `0.0.105`; psycopg `>=3.2,<4`; YuNet y Facenet512 configurados por la aplicación. |
| Base de datos | PostgreSQL 14+ según el SQL/esquema del proyecto; Docker Compose usa `postgres:16-alpine`; la guía AWS describe RDS PostgreSQL 16. Prisma CLI y cliente `^6.19.3`. |
| Autenticación y seguridad | `jsonwebtoken ^9.0.3`, `bcryptjs ^3.0.3`, roles administrativos, tokens temporales de enrolamiento y una clave compartida para llamadas internas a FastAPI. |
| Archivos y reportes | `xlsx ^0.18.5` para exportación a Excel; `multer ^2.4.0` permanece en la ruta residual de importación. |
| Interfaz y estilos | Vite, TypeScript, CSS y dependencias Tailwind declaradas en el paquete raíz. |
| Despliegue | Docker Compose, Nginx no privilegiado y Certbot (configuración versionada en el repositorio). |

Las versiones son las declaradas por los manifiestos; no representan una medición de las versiones instaladas en un servidor. El repositorio no declara un mínimo local de Node o Python mediante `engines`/`requires-python`. Node 20 y Python 3.12 son las versiones de las imágenes Docker respectivas.

## 3. Prerrequisitos

Para trabajar localmente se requiere:

- Node.js y npm. La imagen de backend está basada en Node 20; el repositorio no establece una versión mínima local mediante `engines`.
- PostgreSQL compatible con el esquema y las migraciones (el SQL del proyecto indica PostgreSQL 14+). También se puede usar el servicio PostgreSQL 16 de Compose.
- Python y pip si se ejecuta FastAPI fuera de Docker. El Dockerfile usa Python 3.12, pero `requirements.txt` no especifica la versión mínima admitida localmente.
- Un navegador con acceso a cámara. `getUserMedia` requiere HTTPS o un contexto local seguro como `localhost`.

Para Docker se necesita Docker Engine con Compose. La guía AWS de referencia propone EC2 y RDS; sus recursos, costos, certificados, conectividad y disponibilidad no se han comprobado como un despliegue activo.

## 4. Instalación

### 4.1 Obtener el código e instalar Node

Usa la URL real del repositorio en el lugar indicado:

```bash
git clone <URL-del-repositorio> registro-asistencia-aifa
cd registro-asistencia-aifa
npm install
```

La raíz y `frontend/` tienen manifiestos y dependencias independientes. Los scripts raíz (`npm run dev`, `npm run build`, `npm run test:backend`, entre otros) usan las dependencias instaladas desde la raíz. Para ejecutar las pruebas Vitest del frontend, instala también las dependencias del paquete frontend:

```bash
cd frontend
npm install
cd ..
```

Docker hace explícitamente ambas instalaciones en su etapa de compilación (`npm ci` en la raíz y `npm ci --prefix frontend`).

### 4.2 Preparar variables

Copia `.env.example` como `.env` en la raíz y completa los valores para el escenario local. Por ejemplo:

```bash
cp .env.example .env
```

En PowerShell:

```powershell
Copy-Item .env.example .env
```

Configura al menos `DATABASE_URL`, `JWT_SECRET` y una `AIFA_FACIAL_API_KEY` compartida entre Express y FastAPI. Para usar la ruta de registro de administradores, configura también `ADMIN_REGISTRO_CODIGO`. No copies secretos reales al repositorio.

### 4.3 Preparar PostgreSQL y Prisma

Crea o selecciona una base PostgreSQL local y ajusta `DATABASE_URL`. La variable debe apuntar a la base a la que se conectarán Express y FastAPI. En la sección de base de datos se describen los comandos de desarrollo de Prisma.

### 4.4 Preparar FastAPI local (opcional para la interfaz; necesario para reconocimiento)

Desde la raíz, prepara un entorno Python e instala las dependencias declaradas:

```bash
python -m venv servicio-reconocimiento-facial/.venv
```

En PowerShell:

```powershell
.\servicio-reconocimiento-facial\.venv\Scripts\python.exe -m pip install -r servicio-reconocimiento-facial\requirements.txt
.\servicio-reconocimiento-facial\.venv\Scripts\python.exe -m uvicorn app:app --app-dir servicio-reconocimiento-facial --host 127.0.0.1 --port 8000
```

En Linux/macOS, activa el entorno o usa su intérprete:

```bash
servicio-reconocimiento-facial/.venv/bin/python -m pip install -r servicio-reconocimiento-facial/requirements.txt
servicio-reconocimiento-facial/.venv/bin/python -m uvicorn app:app --app-dir servicio-reconocimiento-facial --host 127.0.0.1 --port 8000
```

El servicio facial carga el `.env` de la raíz. La configuración local de Express usa `http://127.0.0.1:8000` como valor predeterminado para `AIFA_FACIAL_URL`.

## 5. Configuración de variables de entorno

La plantilla de referencia es `.env.example`. El servicio facial también incluye `servicio-reconocimiento-facial/.env.example`; la aplicación carga por defecto el `.env` de la raíz. Los valores que aparecen en las plantillas son ejemplos o placeholders, no credenciales para producción.

### Backend, base de datos y seguridad

| Variable | Obligatoria / valor predeterminado | Función |
| --- | --- | --- |
| `DATABASE_URL` | Obligatoria para Prisma y FastAPI | Conexión PostgreSQL. En Docker local usa el host `db`; con RDS, el endpoint de RDS. |
| `JWT_SECRET` | Obligatoria; producción requiere al menos 32 caracteres aleatorios | Firma sesiones administrativas y tokens de enrolamiento. |
| `ADMIN_REGISTRO_CODIGO` | Opcional en desarrollo (vacío deshabilita el registro); requerida por Compose y producción, mínimo 12 caracteres | Código servidor para `POST /api/admin/registro`. No se distribuye en el frontend. |
| `AIFA_FACIAL_API_KEY` | Necesaria para reconocimiento/enrolamiento; producción y Compose la requieren; mínimo 32 caracteres | Secreto compartido entre Express y FastAPI, enviado como `X-Internal-Api-Key`. |
| `NODE_ENV` | Desarrollo por defecto en la plantilla | Activa los comportamientos de producción, entre ellos el cierre por configuración insegura y la desactivación de Swagger de Express. |
| `PORT` | `3001` | Puerto HTTP de Express. |
| `TRUST_PROXY` | `1` | Saltos de proxy confiables para IP del cliente detrás de Nginx. Debe corresponder al proxy real. |
| `CORS_ORIGINS` | Vacía por defecto | Orígenes adicionales de CORS para Express. Con Vite/Nginx los frontends llaman al mismo origen a través de `/api`. |
| `ASISTENCIA_INTERVALO_MIN_SEG` | `60` | Intervalo mínimo entre marcajes consecutivos del mismo empleado; `0` lo desactiva. |
| `MARCAJE_MAX_POR_MINUTO` | `30` | Límite de intentos de marcaje por minuto y por IP. |
| `UPLOADS_DIR` | Opcional; por defecto `./uploads` en local | Raíz privada para evidencias de asistencia. En Compose se fija a `/var/lib/aifa/uploads`. |

### Seed y cuentas administrativas

| Variable | Uso |
| --- | --- |
| `ADMIN_USUARIO` | Usuario del SUPERADMIN creado por `npm run seed`; por defecto el seed usa `admin`. |
| `ADMIN_PASSWORD` | Contraseña inicial del seed. Si se omite, el seed usa su valor interno y obliga a cambiarla al primer acceso. Define una contraseña propia para el entorno. |
| `ADMIN_EMAIL` | Correo inicial del SUPERADMIN; debe pertenecer a `@carga-aerea.com`. |

### Servicio facial

| Variable | Obligatoria / valor predeterminado | Función |
| --- | --- | --- |
| `AIFA_FACIAL_URL` | `http://127.0.0.1:8000` en desarrollo; Compose usa `http://facial:8000` | URL de FastAPI vista desde Express. |
| `AIFA_FACIAL_DATA_DIR` | Opcional; local por defecto `data/biometria` | Directorio de fotos de referencia, dentro del cual se crea `fotos/`. Compose lo fija a `/var/lib/aifa/biometria`. |
| `DEEPFACE_HOME` | Opcional | Caché/pesos de DeepFace. En la imagen facial se configura `/opt/deepface`. |
| `AIFA_FACIAL_DOCS` | Deshabilitada por defecto | Con valor `1` habilita `/docs` y OpenAPI de FastAPI; solo para uso de desarrollo. |
| `AIFA_FACIAL_UMBRAL_RECONOCIMIENTO` | `0.30` | Distancia coseno máxima para aceptar una coincidencia. |
| `AIFA_FACIAL_UMBRAL_DUPLICADO` | `0.30` | Umbral para detectar referencias de rostro duplicadas. |
| `AIFA_FACIAL_MARGEN_AMBIGUEDAD` | `0.08` | Separación mínima entre la mejor coincidencia y la segunda durante reconocimiento. |

Los valores umbral son configuración del algoritmo, no una garantía de acierto. Cambiarlos afecta falsos positivos y falsos negativos; su ajuste requiere calibración con datos adecuados.

### Frontend, Docker, dominios y certificados

| Variable | Uso |
| --- | --- |
| `VITE_KIOSK_URL`, `VITE_ADMIN_URL` | URLs entre aplicaciones fijadas durante la compilación del frontend; Compose las deriva de las variables de host y esquema. |
| `AIFA_KIOSK_HOST`, `AIFA_ADMIN_HOST` | Nombres de host que Nginx atiende para el kiosco y Admin. |
| `AIFA_PUBLIC_SCHEME` | Esquema público usado al compilar URLs; `http` para el ejemplo Docker local y `https` en la guía AWS. |
| `AIFA_HTTPS_REDIRECT` | `on` redirige HTTP a HTTPS (salvo ACME); `off` permite HTTP, valor previsto para `*.localhost`. |
| `AIFA_HTTP_PORT`, `AIFA_HTTPS_PORT` | Puertos del host publicados por Nginx; por defecto 80 y 443. Dentro del contenedor son 8080 y 8443. |
| `LETSENCRYPT_EMAIL` | Correo para Certbot y sus avisos. |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Configuran el contenedor `db`, usado únicamente con perfil `local-db`. No configuran RDS. |

No se documenta aquí ningún valor secreto real. `.env` y `.env.*` están excluidos de Git salvo `.env.example`.

## 6. Configuración de base de datos

### Prisma y migraciones

El esquema vigente está en `backend/prisma/schema.prisma`; las migraciones activas están en `backend/prisma/migrations/`. El SQL de referencia está en `backend/prisma/database.sql`. La configuración Prisma de la raíz y los scripts `prisma:generate` y `prisma:migrate` apuntan al esquema de backend.

En desarrollo, con `DATABASE_URL` ya configurada:

```bash
npm run prisma:generate
npm run prisma:migrate
```

`npm run prisma:migrate` ejecuta `prisma migrate dev` y puede crear/aplicar cambios de esquema; úsalo en una base de desarrollo. El backend de Docker aplica migraciones existentes con `prisma migrate deploy` desde `backend/docker-entrypoint.sh` antes de arrancar Express. El comando de despliegue no se ejecutó como parte de esta documentación.

### Modelos vigentes

El esquema Prisma contiene diez modelos:

| Modelo | Responsabilidad y relación principal |
| --- | --- |
| `CatSede` | Catálogo de sedes; una sede puede relacionarse con muchos empleados. |
| `CatArea` | Catálogo de áreas; un área puede relacionarse con muchos empleados. |
| `CatTurno` | Horas de entrada/salida, tolerancia y estado del turno; se relaciona con empleados y asistencias. |
| `Empleado` | Número y nombre, estado, datos de baja y referencias opcionales a sede, área y turno; tiene biometría y asistencias. |
| `Administrador` | Usuario, hash de contraseña, correo, rol, estado y obligación de cambio de contraseña; puede autorizar biometría, registrar cargas y generar auditoría. |
| `BiometriaEmpleado` | Descriptor facial y metadatos JSON de fotos de referencia; pertenece a un empleado y puede identificar al administrador que la registró. |
| `Asistencia` | Evento, turno asociado, timestamp, fecha/hora y estatus/minutos de puntualidad; pertenece a empleado y puede tener fotografías. |
| `Fotografia` | Ruta y fecha de captura de la evidencia de una asistencia. El archivo se conserva fuera de PostgreSQL. |
| `CargaMasiva` | Metadatos y resultado de una carga masiva residual; tiene relación con el administrador que la ejecutó. |
| `AuditoriaLog` | Acción, entidad afectada, referencia, detalles, IP y timestamp; puede asociarse a un administrador. |

Los enums incluyen estado del empleado (`ACTIVO`, `INACTIVO`), tipos de asistencia, estatus de puntualidad, rol (`SUPERADMIN`, `ADMIN`) y estado de carga. No existen en el esquema actual los modelos antiguos `SolicitudActivacion`, `Importacion` e `ImportacionDetalle`.

### Acceso a datos

- **Express → PostgreSQL:** Prisma Client y `DATABASE_URL`.
- **FastAPI → PostgreSQL:** acceso directo con psycopg/SQL usando `DATABASE_URL`; no pasa por Express ni Prisma. Lee empleados, áreas, sedes y biometría; escribe/actualiza `biometria_empleado`.
- **Local:** se puede apuntar a PostgreSQL instalado localmente o usar el servicio `db` de Compose.
- **Docker local:** el servicio `db` usa PostgreSQL 16 y el perfil `local-db`; el resto de servicios lo alcanza por el host interno `db`.
- **AWS documentado:** `DATABASE_URL` apunta a RDS PostgreSQL 16 privado. RDS no es el servicio `db` de Compose.

El trigger `trg_asistencia_fecha_hora` deriva `fecha` y `hora` del `timestamp` en la zona `America/Mexico_City`.

## 7. Ejecución del proyecto

### Modo de desarrollo con Vite

Desde la raíz:

```bash
npm run dev
```

Este script arranca Express y el panel administrativo en paralelo. Para añadir el kiosco, inicia otra terminal:

```bash
npm run dev:kiosk
```

También se pueden iniciar por separado:

```bash
npm run server
npm run dev:admin
npm run dev:kiosk
```

| Servicio | URL/puerto local | Observaciones |
| --- | --- | --- |
| Panel administrativo | `http://localhost:5173/` | Vite Admin; `/api` usa proxy a Express. |
| Kiosco | `http://localhost:5174/` | Vite Kiosco; `/api` usa proxy a Express. |
| API Express | `http://localhost:3001/` | Puerto predeterminado; la API de salud es `/api/health`. |
| FastAPI | `http://127.0.0.1:8000/` | Proceso independiente; necesario para reconocimiento/enrolamiento facial. |
| PostgreSQL local | `localhost:5432` si se instala localmente | La conexión concreta depende de `DATABASE_URL`. |

El navegador llama al mismo origen `/api`; en desarrollo, cada Vite proxya esas rutas a `localhost:3001`. FastAPI y PostgreSQL no son llamados directamente por las aplicaciones del navegador.

### PostgreSQL con Docker Compose

El perfil `local-db` incorpora PostgreSQL. Antes de levantar Compose, configura un `.env.docker` con dominios locales y secretos propios. La plantilla de valores del archivo puede seguir este formato (reemplaza los placeholders; no uses estos marcadores literalmente):

```env
AIFA_KIOSK_HOST=kiosco.localhost
AIFA_ADMIN_HOST=admin.localhost
AIFA_PUBLIC_SCHEME=http
AIFA_HTTPS_REDIRECT=off
POSTGRES_DB=asistencia_aifa
POSTGRES_USER=aifa
POSTGRES_PASSWORD=<password-local>
DATABASE_URL=postgresql://aifa:<password-local>@db:5432/asistencia_aifa?schema=public
JWT_SECRET=<secreto-aleatorio-de-al-menos-32-caracteres>
ADMIN_REGISTRO_CODIGO=<codigo-de-al-menos-12-caracteres>
AIFA_FACIAL_API_KEY=<secreto-compartido-de-al-menos-32-caracteres>
ADMIN_USUARIO=admin
ADMIN_PASSWORD=<contraseña-inicial-propia>
ADMIN_EMAIL=admin@carga-aerea.com
```

La contraseña de la URL debe ser compatible con codificación de URL si contiene caracteres reservados. Para iniciar los servicios:

```bash
docker compose --env-file .env.docker --profile local-db up -d --build
docker compose --env-file .env.docker ps
```

Nginx sirve `http://kiosco.localhost` y `http://admin.localhost` por defecto en este escenario. El backend aplica las migraciones pendientes al arrancar. El seed inicial se ejecuta por separado solo si se necesita crear el SUPERADMIN y los catálogos base:

```bash
docker compose --env-file .env.docker exec backend node dist-server/prisma/seed.mjs
```

El seed no crea empleados de prueba. Los volúmenes persisten aunque se detengan los servicios; revisa Docker Compose antes de borrar volúmenes.

## 8. Usuarios del sistema

### Administradores

El inicio de sesión se realiza en el panel y acepta usuario o correo corporativo con contraseña. Las contraseñas se almacenan mediante bcrypt. El backend entrega un JWT con vigencia de 8 horas; la interfaz guarda el JWT en `localStorage` o `sessionStorage`, según la opción de persistencia, y lo envía en `Authorization: Bearer`. La aplicación no usa una cookie `HttpOnly`: el token queda accesible al JavaScript del origen y no cuenta con la protección de lectura que ofrece ese atributo.

Los roles actuales son:

- `SUPERADMIN`: permisos administrativos elevados, incluida la gestión de cuentas administrativas protegida por rol.
- `ADMIN`: acceso al trabajo administrativo ordinario según las rutas protegidas.

La API valida la firma y vigencia del JWT y vuelve a comprobar en la base de datos que la cuenta exista y siga activa; ciertas rutas exigen además `SUPERADMIN`. Una cuenta con cambio de contraseña pendiente debe cambiarla antes de continuar con las rutas ordinarias. Este control del servidor limita el acceso a endpoints administrativos, pero no evita que un script ejecutado en el navegador lea un JWT guardado en Web Storage.

`POST /api/admin/registro` crea un usuario de rol `ADMIN` usando `authorizationCode`; no exige un JWT de administrador, pero necesita que `ADMIN_REGISTRO_CODIGO` esté configurado y coincida. La contraseña debe cumplir las reglas de fortaleza del backend y el correo, si se incluye, debe ser de `@carga-aerea.com`. La ruta limita intentos por IP. No se documenta aquí ningún código ni contraseña.

El SUPERADMIN inicial se crea con `npm run seed` o el comando equivalente dentro de Docker. Define `ADMIN_USUARIO`, `ADMIN_PASSWORD` y `ADMIN_EMAIL` de acuerdo con `.env.example`. Si se omite contraseña, el seed usa su valor interno y obliga a cambiarla al primer acceso; no reutilices credenciales predeterminadas.

### Empleados

Los empleados no tienen cuenta ni contraseña para marcar asistencia. El kiosco reconoce a la persona por rostro. El administrador crea y actualiza el padrón desde el panel y puede cambiar el estado. El sistema no ofrece registro público ni solicitudes de activación de empleados.

## 9. Registro de asistencia

### Secuencia diaria

La API espera este orden para cada empleado y día local:

1. `ENTRADA`
2. `SALIDA_A_COMER`
3. `REGRESO_DE_COMIDA`
4. `SALIDA`

El backend rechaza repeticiones, saltos de secuencia y marcajes después de completar la jornada. Hay un intervalo mínimo configurable entre registros consecutivos; por defecto es de 60 segundos. También limita intentos por minuto según IP.

### Recorrido de un marcaje

1. El kiosco captura una foto y envía `fotoBase64` a `POST /api/asistencias` sin sesión administrativa.
2. Express aplica el limitador de intentos y exige una fotografía JPEG real de hasta 2 MiB.
3. Express envía la imagen como multipart a FastAPI con `X-Internal-Api-Key`; FastAPI compara el rostro con referencias biométricas guardadas en PostgreSQL.
4. FastAPI devuelve el resultado de identificación. Express usa el número reconocido para consultar el empleado vigente con Prisma; no confía en un número enviado por el navegador.
5. Express comprueba que el empleado exista y esté activo, revisa intervalo y secuencia, y determina el evento que toca.
6. Calcula puntualidad cuando aplica, escribe la fotografía en el directorio privado y persiste `Asistencia` y `Fotografia` en una transacción Prisma.
7. PostgreSQL genera fecha/hora del registro con el trigger. Express devuelve al kiosco el evento, resultado de reconocimiento y siguiente paso.

Si el rostro no se reconoce, el servicio no está disponible, el empleado está inactivo, la foto es inválida, el límite de intentos se excede o la jornada está completa, el backend devuelve el estado correspondiente y no crea un nuevo marcaje. Si falla la transacción después de escribir el archivo, el backend elimina el archivo pendiente en `finally`; no existe un barrido periódico de archivos huérfanos si el proceso se interrumpe abruptamente.

### Reglas de puntualidad

Los valores configurados por el seed vigente son **Matutino 06:00–14:00** y **Vespertino 14:00–22:00**, ambos con 10 minutos de tolerancia de entrada. Son valores del proyecto; Recursos Humanos debe confirmar si corresponden a los horarios oficiales aplicables.

| Evento | Regla |
| --- | --- |
| `ENTRADA` | `A_TIEMPO` hasta e incluyendo hora de entrada + tolerancia. Después es `RETARDO`; los minutos se cuentan desde la hora programada de entrada. |
| `SALIDA` | `A_TIEMPO` a partir de la hora de salida programada. Antes es `SALIDA_ANTICIPADA`, con los minutos que faltaban. |
| `SALIDA_A_COMER` | Puntualidad `NO_APLICA`; el reportador muestra «No aplica». |
| `REGRESO_DE_COMIDA` | Puntualidad `NO_APLICA`; el reportador muestra «No aplica». |
| Sin turno | Puntualidad `NO_APLICA`. |

No está implementada una regla para medir una duración máxima de comida de 60 minutos ni calcular excedentes. Los turnos que cruzan medianoche tampoco están soportados.

## 10. Fotografía y reconocimiento facial

### Fotografías de asistencia

Son evidencias de cada uno de los cuatro eventos. El kiosco prepara JPEG; Express valida los bytes del archivo y rechaza contenido que no sea JPEG completo o supere 2 MiB. Después de superar reconocimiento y reglas de registro, Express guarda la imagen en `UPLOADS_DIR/asistencias/` con nombre no predecible y permisos de archivo restringidos. PostgreSQL guarda en `Fotografia.rutaReferencia` una referencia, no el contenido de la imagen.

El archivo se recupera por `GET /api/asistencias/:id/fotografia`, protegido con JWT administrativo y `Cache-Control: private, no-store`. Express sirve el archivo desde su directorio privado; en Docker, `uploads_data` conserva estos archivos. La eliminación administrativa del marcaje elimina también el archivo asociado. No se encontró un proceso automático que elimine evidencias por antigüedad; esto describe el código, no una política de retención.

### Reconocimiento y fotografías biométricas

La configuración de FastAPI usa YuNet como detector y Facenet512 para generar descriptores, comparados mediante distancia coseno. Los pesos se preparan en la construcción de la imagen facial. El servicio requiere referencias faciales adecuadas en `biometria_empleado`; la similitud depende de la captura, iluminación, pose, datos disponibles y umbrales configurados. Un resultado de coincidencia no debe interpretarse como una garantía universal de identidad.

El servicio facial valida imágenes de acuerdo con la operación. La ruta de reconocimiento FastAPI admite imágenes JPEG, PNG o WEBP hasta 5 MiB cuando se accede directamente; el flujo actual del kiosco pasa primero por Express, que únicamente admite JPEG real de hasta 2 MiB. El registro de referencias exige JPEG de hasta 2 MiB, rostro válido y controles de duplicidad.

Las fotos biométricas se escriben en `AIFA_FACIAL_DATA_DIR/fotos/` (en Compose, `/var/lib/aifa/biometria/fotos`, volumen `biometria_data`). El descriptor y los metadatos de referencia se guardan en la tabla `biometria_empleado`. FastAPI accede directamente a PostgreSQL con psycopg; Express no media esas consultas SQL. El servicio FastAPI lee estos archivos durante el reconocimiento y los sirve en sus rutas internas de consulta, protegidas con `X-Internal-Api-Key`; Express transmite nuevas capturas al servicio. No se encontró una eliminación automática de referencias biométricas por antigüedad ni una política de retención implementada en el código. El flujo web llega a FastAPI a través de Express; el navegador no llama directamente a ese servicio. La clave compartida autentica las solicitudes, pero no cifra por sí misma el tráfico: Compose usa HTTP en la red interna entre backend y FastAPI.

### Enrolamiento desde el panel

1. El administrador autenticado guarda/selecciona al empleado y solicita autorización de enrolamiento.
2. Express emite un JWT temporal ligado a ese empleado y a la cuenta administradora, con audiencia y tipo propios. Dura 10 minutos y permite hasta tres capturas exitosas.
3. El panel abre el kiosco con el token en el fragmento `#token=...`; el kiosco lo elimina de la barra de direcciones al cargar.
4. El kiosco envía el token a Express para consultar la sesión. Express verifica firma, audiencia, tipo, expiración y que el administrador emisor siga activo y no tenga cambio de contraseña pendiente.
5. Cada foto se envía a Express, que valida JPEG y reenvía el archivo y metadatos de empleado a FastAPI usando la clave interna.
6. FastAPI verifica el empleado con PostgreSQL, valida el rostro y duplicidad, almacena la foto y actualiza descriptor/referencias en PostgreSQL.

El contador de tres capturas exitosas vive en memoria del proceso Express. Existe también una ruta administrativa para registrar una foto biométrica directamente desde el panel sin el token del kiosco.

## 11. Gestión del personal

El panel permite crear, consultar, editar y cambiar el estado de empleados. Al editar se pueden asignar los catálogos de sede, área y turno disponibles. Los catálogos se consultan desde endpoints de lectura; el panel **no** crea, modifica ni elimina registros de catálogo.

La desactivación solicita motivo y se conserva como baja lógica. El endpoint de eliminación de empleado exige motivo: si hay historial de asistencias, realiza baja lógica para preservar historial; si no hay asistencias, elimina el empleado del padrón.

El enrolamiento facial se inicia desde la ficha del empleado y continúa en el kiosco con autorización temporal (o mediante la foto adjunta del flujo administrativo). No existe registro público de empleados ni flujo de solicitudes de activación.

## 12. Reportador

El reportador está integrado al panel y se conecta a rutas Express protegidas con sesión administrativa. Incluye:

- Filtro por fecha exacta, intervalo de fechas, mes, sede, área, tipo de evento y búsqueda por nombre o número de empleado.
- Consulta paginada: el backend limita cada página a 50 filas como máximo.
- Visualización de la foto de evidencia mediante ruta protegida.
- Corrección del tipo de marcaje con motivo; el backend impide dejar la secuencia diaria inválida.
- Eliminación con motivo; solo permite eliminar si el resto de eventos conserva un prefijo válido de secuencia, y elimina la evidencia asociada.
- Auditoría de las correcciones y eliminaciones administrativas.
- Resumen de métricas del día en el dashboard.

Los eventos de comida se muestran con puntualidad «No aplica». El reportador no calcula exceso de duración de comida.

## 13. Importación y exportación

### Importación de empleados

No hay interfaz de importación en el panel actual. Express conserva `POST /api/empleados/importar`, requiere JWT administrativo y acepta un archivo Excel `.xlsx`/`.xls` en campo `file`, con límite de 5 MiB. La ruta procesa filas y registra resultados en `CargaMasiva` cuando puede. Debe tratarse como endpoint residual del backend, no como funcionalidad disponible para los usuarios del panel.

No se encontró una ruta actual de deshacer importación. La migración que alude a esa función está bajo `backend/prisma/migrations_backup_v1/`, fuera de las migraciones vigentes.

### Exportación de asistencias

La interfaz de reportes ofrece exportación Excel mediante `GET /api/asistencias/exportar`, con los filtros del reporte. Admite fecha, mes o rango de hasta 31 días, junto con búsqueda, sede, área y tipo. Esta exportación corresponde a asistencias; no es una importación de personal.

## 14. Acceso al sistema y rutas

### Aplicaciones web

| Aplicación | Acceso en desarrollo | Acceso Docker |
| --- | --- | --- |
| Panel administrativo | `http://localhost:5173/` | Host definido por `AIFA_ADMIN_HOST`. |
| Kiosco | `http://localhost:5174/` | Host definido por `AIFA_KIOSK_HOST`. |

Cada interfaz tiene su propia entrada; el login administrativo forma parte del panel y no requiere una ruta separada tipo `/admin/login`. En Docker, Nginx sirve cada bundle en su host y proxya `/api` a Express.

### API Express

`JWT` indica autenticación administrativa Bearer; `SUPERADMIN` añade ese requisito de rol. Las rutas marcadas como internas se consumen por el kiosco o por el proxy facial según se indique.

| Método y ruta | Acceso | Uso |
| --- | --- | --- |
| `GET /api/health` | Público | Salud simple de Express. |
| `POST /api/admin/login` | Público | Inicia sesión y entrega JWT. |
| `POST /api/admin/registro` | Sin JWT; exige `authorizationCode` válido y limitación por IP | Crea cuenta administrativa `ADMIN`. |
| `GET /api/admin/me` | JWT; permite cambio pendiente | Consulta perfil de sesión. |
| `PUT /api/admin/password` | JWT; permite cambio pendiente | Cambia contraseña. |
| `GET /api/admin/usuarios` | JWT + SUPERADMIN | Lista administradores. |
| `PATCH /api/admin/usuarios/:id/email` | JWT + SUPERADMIN | Asigna/corrige correo corporativo. |
| `POST /api/admin/usuarios/:id/restablecer-password` | JWT + SUPERADMIN | Genera contraseña temporal para otro administrador. |
| `GET /api/catalogos/sedes`, `GET /api/catalogos/areas`, `GET /api/catalogos/turnos` | JWT | Consulta catálogos; no ofrece CRUD de catálogos. |
| `GET /api/empleados`, `GET /api/empleados/:numero`, `GET /api/empleados-activos` | JWT | Consulta padrón. |
| `POST /api/empleados`, `PUT /api/empleados/:numero`, `PATCH /api/empleados/:numero/estado`, `DELETE /api/empleados/:numero` | JWT | Alta, edición, cambio de estado y eliminación/baja según historial. |
| `POST /api/empleados/importar` | JWT; residual | Importación Excel en backend sin opción en el panel. |
| `GET /api/asistencias/hoy/:numero` | JWT | Consulta asistencias de hoy en contexto administrativo. |
| `POST /api/asistencias` | Público para kiosco; sin JWT administrativo | Envía foto para reconocimiento y marcaje. |
| `GET /api/asistencias`, `GET /api/asistencias/exportar`, `GET /api/dashboard/resumen` | JWT | Reportes, exportación y resumen. |
| `GET /api/asistencias/:id/fotografia` | JWT | Recupera evidencia. |
| `PATCH /api/asistencias/:id`, `DELETE /api/asistencias/:id` | JWT; requieren motivo | Corrige o elimina marcaje sujeto a reglas de secuencia. |
| `POST /api/biometria/empleados/:numero/fotos` | JWT | Registra foto de referencia desde Admin. |
| `POST /api/biometria/enrolamientos` | JWT | Autoriza enrolamiento en kiosco. |
| `GET /api/biometria/enrolamiento`, `POST /api/biometria/enrolamiento/fotos` | Token temporal de enrolamiento | Consulta sesión y envía captura autorizada. |

Express sirve Swagger UI en `/api/docs` fuera de producción. Nginx de Compose bloquea el prefijo `/api/docs` desde el acceso web.

### API FastAPI interna

No es una API pública del navegador. Docker no publica el puerto 8000 y Nginx no comparte la red `servicios` donde está FastAPI.

| Método y ruta | Acceso en FastAPI | Uso |
| --- | --- | --- |
| `GET /health` | Público dentro de la red donde sea alcanzable | Señal mínima de salud; la imagen/Compose la usan como healthcheck. |
| `POST /detectar-rostro`, `POST /reconocer-rostro` | Clave `X-Internal-Api-Key` | Detecta o reconoce la imagen enviada. Express usa la ruta de reconocimiento. |
| `POST /registros-fotograficos` | Clave `X-Internal-Api-Key` | Guarda referencia facial enviada por Express. |
| `GET /registros-fotograficos`, `GET /empleados`, `GET /registros-fotograficos/{registro_id}`, `GET /registros-fotograficos/{registro_id}/foto` | Clave `X-Internal-Api-Key` | Consultas y foto de referencia para herramientas internas; no son rutas del frontend. |

Las rutas `/docs` y `/openapi.json` de FastAPI solo se habilitan si `AIFA_FACIAL_DOCS=1`.

## 15. Estructura del proyecto

```text
.
├── backend/
│   ├── prisma/
│   │   ├── migrations/             Migraciones vigentes
│   │   ├── migrations_backup_v1/   Migraciones archivadas, no vigentes
│   │   ├── schema.prisma           Modelos, enums e índices
│   │   ├── database.sql            SQL de referencia
│   │   └── seed.ts                 SUPERADMIN y catálogos iniciales
│   ├── scripts/                    Scripts heredados de integración
│   ├── server/
│   │   ├── index.ts                API Express, rutas y orquestación
│   │   ├── puntualidad.ts          Reglas de puntualidad
│   │   ├── fechas.ts               Fecha/hora America/Mexico_City
│   │   ├── imagenes.ts             Validación JPEG
│   │   ├── servicioFacial.ts       Cliente Express → FastAPI
│   │   ├── tokensEnrolamiento.ts   Tokens y límite de capturas
│   │   └── *.spec.ts               Pruebas unitarias Node
│   └── Dockerfile                  Imagen backend
├── frontend/
│   ├── src/admin/                  Entrada y app del panel
│   ├── src/kiosk/                  Entrada y app del kiosco
│   ├── src/components/admin/       Componentes administrativos
│   ├── src/components/kiosk/       Componentes del kiosco
│   ├── src/services/               Cliente API y pruebas Vitest
│   ├── vite.admin.config.mjs       Vite Admin, puerto 5173
│   ├── vite.kiosk.config.mjs       Vite kiosco, puerto 5174
│   ├── nginx/                      Plantillas, proxy y cabeceras
│   ├── index.html                  Entrada del panel
│   └── kiosk.html                  Entrada del kiosco
├── servicio-reconocimiento-facial/
│   ├── app.py                      API FastAPI y acceso SQL con psycopg
│   ├── reindexar_embeddings.py     Reindexación/calibración de vectores
│   ├── requirements.txt            Dependencias Python
│   └── Dockerfile                  Imagen FastAPI facial
├── deploy/certbot/                 Hook para copiar certificados
├── tests/                           Prueba aislada heredada
├── docs/                            Requerimientos y diagramas
├── docker-compose.yml              Servicios, redes y volúmenes Docker
├── DESPLIEGUE_AWS.md                Guía de referencia AWS
├── .env.example                     Plantilla de variables
└── package.json                     Dependencias y scripts raíz
```

Además existen archivos de salida, datos locales y artefactos generados. El árbol resume las áreas principales versionadas; no representa datos de producción.

## 16. Pruebas y verificación

| Ubicación | Contenido y observaciones |
| --- | --- |
| `backend/server/*.spec.ts` | Pruebas Node para validaciones, seguridad, puntualidad e imágenes; `npm run test:backend` es el script raíz declarado. |
| `frontend/src/**/*.spec.ts` | Pruebas Vitest de cliente API, utilidades, validaciones y procesamiento de imágenes; requieren dependencias instaladas desde `frontend/`. |
| `tests/punctuality-aifa.isolated.test.ts` | Prueba aislada heredada; no aparece asociada a un script de test raíz. |
| `servicio-reconocimiento-facial/test_biometric_duplicates.py` | Archivo de prueba facial; los manifiestos no declaran un script Python de test. |
| `backend/scripts/test_*.ts` | Scripts de integración/manuales. Algunos reflejan solicitudes o importación antigua y pueden modificar la base; revísalos y usa únicamente una base de pruebas. |

Hay pruebas Node en `backend/server/*.spec.ts` y el manifiesto raíz define `npm run test:backend`. El frontend incluye archivos `*.spec.ts` y `frontend/package.json` define `npm test` con Vitest. También existen `tests/punctuality-aifa.isolated.test.ts`, `servicio-reconocimiento-facial/test_biometric_duplicates.py` y scripts bajo `backend/scripts/`.

Los scripts backend incluyen escenarios de asistencia, integración, fecha/hora, fotografía, solicitudes e importación. Algunos reflejan funciones retiradas o supuestos antiguos; revísalos antes de usarlos como evidencia de comportamiento vigente. Las pruebas de integración pueden iniciar sesión con datos concretos y escribir en la base; deben ejecutarse solo contra una base de pruebas. No hay un script único de paquete raíz declarado para ejecutar todos los tests Python y TypeScript.

**No se ejecutaron pruebas, builds, instalaciones, servicios, seeds ni migraciones al actualizar este documento.** La existencia de archivos de prueba no significa que pasen. El flujo facial integral y los procesos Docker/AWS tampoco se verificaron aquí.

## 17. Comandos disponibles

Los scripts siguientes aparecen en `package.json` raíz, salvo donde se indica. Los comandos que alteran base de datos o generan artefactos deben usarse en el entorno adecuado; no se ejecutaron al redactar esta documentación.

### Scripts raíz

| Comando | Función declarada |
| --- | --- |
| `npm run dev` | Arranca Express y Admin en desarrollo. |
| `npm run dev:all` | Arranca Express, Admin y kiosco. |
| `npm run server` / `npm run dev:server` | Arranca Express con `tsx`. |
| `npm run dev:admin` | Arranca Vite Admin. |
| `npm run dev:kiosk` | Arranca Vite del kiosco. |
| `npm run build` | Compila Admin y kiosco; no compila el bundle backend. |
| `npm run build:admin`, `npm run build:kiosk` | Compila una interfaz. |
| `npm run build:server` | Bundle backend y seed en `dist-server/`. |
| `npm run preview`, `npm run preview:admin`, `npm run preview:kiosk` | Vista previa de bundles frontend. |
| `npm run serve:admin`, `npm run serve:kiosk` | Sirve directorios de salida mediante `serve.cjs`. |
| `npm run typecheck` | Verificación TypeScript del frontend. |
| `npm run seed` | Crea/actualiza SUPERADMIN y catálogos iniciales; escribe en la base. |
| `npm run prisma:generate` | Genera Prisma Client para el esquema backend. |
| `npm run prisma:migrate` | `prisma migrate dev`; aplica cambios en base de desarrollo y puede crear migraciones. |
| `npm run test:backend` | Ejecuta pruebas Node del servidor declaradas en el script. |
| `npm run tunnel`, `npm run tunnel:ngrok` | Inicia herramientas de túnel hacia el puerto 3001 si están instaladas/configuradas. |

### Scripts del paquete frontend

Desde `frontend/` (después de instalar sus dependencias):

| Comando | Función declarada |
| --- | --- |
| `npm run dev:admin`, `npm run dev:kiosk` | Ejecutan Vite para cada interfaz. |
| `npm run build` | Ejecuta builds de Admin y kiosco. |
| `npm run typecheck` | Comprueba tipos del frontend. |
| `npm test` | Ejecuta Vitest. |

### Paquete backend

`backend/package.json` declara `start`, `dev`, `seed`, `prisma:generate` y `prisma:migrate`. Son scripts del paquete backend; el flujo principal del repositorio documenta los comandos raíz para compartir dependencias y configuración.

### Docker y servicio facial

| Comando | Uso |
| --- | --- |
| `docker compose --env-file .env.docker --profile local-db up -d --build` | Levanta Nginx, backend, facial y PostgreSQL local opcional con variables Docker locales. |
| `docker compose --env-file .env.docker ps` | Consulta el estado de los servicios. |
| `docker compose --env-file .env.docker exec backend node dist-server/prisma/seed.mjs` | Ejecuta el seed dentro del backend Docker. |
| `python -m pip install -r servicio-reconocimiento-facial/requirements.txt` | Instala requisitos Python declarados desde la raíz con el entorno virtual activo. |
| `python -m uvicorn app:app --app-dir servicio-reconocimiento-facial --host 127.0.0.1 --port 8000` | Arranca FastAPI local desde la raíz del repositorio. |

Los comandos de Docker locales requieren que `.env.docker` exista y contenga los secretos de ese entorno. Para AWS, sigue la secuencia descrita en `DESPLIEGUE_AWS.md`; ese archivo es la guía de despliegue más completa.

## 18. Despliegue

### Arquitectura Docker Compose

Compose define:

- **Nginx:** único servicio con puertos de host publicados; entrega Admin/Kiosco y proxya `/api` a Express.
- **Backend:** Express/Prisma en puerto interno 3001; ejecuta `prisma migrate deploy` al iniciar; persiste evidencias en `uploads_data`.
- **Facial:** FastAPI en puerto interno 8000; requiere la clave interna y acceso directo PostgreSQL; persiste fotos biométricas en `biometria_data`.
- **db:** PostgreSQL 16 opcional bajo `--profile local-db`, sin publicación de puerto al host.
- **certbot:** contenedor de ejecución puntual bajo el perfil `certbot`; el hook copia los certificados emitidos al volumen que lee Nginx.

Nginx y backend comparten la red `edge`; backend, facial y `db` comparten `servicios`. Nginx no está en `servicios`, así que no llega directamente a FastAPI ni PostgreSQL. Los puertos del host por defecto son 80/443, mapeados a 8080/8443 en Nginx. Los servicios internos no publican sus puertos al host.

### Docker local

Usa `.env.docker` y el perfil `local-db` según los ejemplos de ejecución. También se puede usar PostgreSQL local/externo si `DATABASE_URL` es accesible desde los contenedores y se omite el perfil de base local. En el ejemplo Docker local, los hosts `kiosco.localhost` y `admin.localhost` usan HTTP y `AIFA_HTTPS_REDIRECT=off`.

### AWS documentado

`DESPLIEGUE_AWS.md` describe una arquitectura prevista con EC2, Docker Compose, RDS PostgreSQL 16 privado, DNS para dos subdominios, grupos de seguridad, Nginx y Certbot. Recomienda abrir públicamente 80/443, restringir SSH a la IP operativa y permitir RDS 5432 desde el grupo de seguridad de EC2; no publicar 3001, 8000 o 5432 en Internet.

La guía propone construir imágenes backend, facial y Nginx, levantar Compose, inicializar el SUPERADMIN y emitir/renovar certificados. La renovación de Certbot está documentada mediante una tarea cron. Las fotos de referencia y evidencias deben persistirse/resguardarse junto con sus respectivos volúmenes; la guía también recomienda respaldos automatizados de RDS.

La secuencia de construcción y arranque que muestra la guía es:

```bash
docker compose build backend
docker compose build facial
docker compose build nginx
docker compose up -d --build
docker compose exec backend node dist-server/prisma/seed.mjs
```

La guía documenta Certbot bajo demanda con el perfil `certbot`; el correo y los dominios deben estar configurados en `.env`:

```bash
set -a; . ./.env; set +a
docker compose --profile certbot run --rm certbot certonly \
  --webroot -w /var/www/certbot \
  -d "$AIFA_KIOSK_HOST" -d "$AIFA_ADMIN_HOST" \
  --cert-name aifa --email "$LETSENCRYPT_EMAIL" --agree-tos --no-eff-email \
  --deploy-hook /opt/aifa/copiar-certificados.sh
docker compose restart nginx
```

Estos son pasos y medidas descritos en el repositorio, **no evidencia de un AWS actualmente desplegado ni de que certificados, DNS, conectividad, copias de seguridad o servicios estén funcionando**. Los valores de instancia y almacenamiento que aparecen en la guía son referencias documentadas por el proyecto, no una recomendación vigente de costo o disponibilidad.

## 19. Licencia

El paquete raíz se declara `private` en `package.json`. No se verificó una licencia pública en el repositorio.
