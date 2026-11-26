# Registro de Asistencia AIFA

Sistema web para registrar y controlar la asistencia del personal de AIFA.

El empleado marca entrada, salida a comida, regreso de comida y salida. Cada registro se
captura con una fotografía y queda validado contra la secuencia de la jornada. El
administrador gestiona el personal, resuelve solicitudes de activación, revisa el
reportador e importa o exporta la información en Excel.

---

## Stack tecnológico

| Capa | Tecnología |
| --- | --- |
| Frontend | React 19, React Router 7, TypeScript, Vite 8 |
| Estilos | CSS puro (archivos `src/index.css` y `src/App.css`) |
| Backend | Express 5 sobre Node.js, ejecutado con `tsx` |
| Base de datos | PostgreSQL con Prisma 6 (migraciones y cliente generado) |
| Autenticación | JWT firmado con `jsonwebtoken`, contraseñas con `bcryptjs` |
| Archivos | `multer` para la subida de Excel, `xlsx` para leer y escribir hojas de cálculo |
| Calidad | ESLint 10 con `typescript-eslint` y los plugins de React Hooks |

---

## Prerrequisitos

- Node.js 20.19 o superior, o 22.12 o superior (lo exige Vite 8; probado en Node.js 24).
- npm.
- PostgreSQL 14 o superior, con una base de datos creada y vacía.
- Un navegador con soporte de `getUserMedia` y un contexto seguro
  (`https://` o `http://localhost`) para la captura de la fotografía.

---

## Instalación

```bash
npm install
```

Después, crea el archivo de variables de entorno local:

```bash
cp .env.example .env
```

En Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

Edita `.env` y completa los valores (ver la sección siguiente). El repositorio incluye un
archivo `.env.example` con la estructura y los nombres de las variables, pero **sin valores
reales**.

---

## Configuración de variables de entorno

El archivo `.env` vive solo en tu máquina. **No debe subirse a GitHub**: ya está incluido en
`.gitignore` (línea 10), junto con `node_modules`, `dist` y `src/generated/prisma`.

```env
DATABASE_URL="postgresql://usuario:password@localhost:5432/nombre_bd"
JWT_SECRET=
ADMIN_USUARIO=admin
ADMIN_PASSWORD=
```

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `DATABASE_URL` | Sí | Cadena de conexión a PostgreSQL. La usa Prisma para el esquema y las migraciones. |
| `JWT_SECRET` | Sí | Clave de firma de los tokens de sesión. El backend no tiene valor de respaldo: si falta, se detiene al arrancar. |
| `ADMIN_USUARIO` | No | Nombre del administrador inicial. Si se omite, vale `admin`. Solo la lee `npm run seed`. |
| `ADMIN_PASSWORD` | Condicional | Contraseña del administrador inicial. Obligatoria únicamente la primera vez, cuando el administrador todavía no existe. |

Genera una clave para `JWT_SECRET` con:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Si el administrador ya está creado, `npm run seed` no modifica su contraseña. Para cambiarla
en ese caso, actualiza el hash `passwordHash` de la fila en `Administrador`.

---

## Configuración de base de datos

El proyecto usa el archivo `prisma.config.ts`, que apunta a `prisma/schema.prisma` y a la
carpeta `prisma/migrations`. El cliente de Prisma se genera como código TypeScript dentro de
`src/generated/prisma`, directorio que también está en `.gitignore` y se reconstruye con
`npm install` o con el comando siguiente.

Aplica las migraciones incluidas y genera el cliente:

```bash
npx prisma migrate deploy
npx prisma generate
```

Para Developing, `npx prisma migrate dev` crea una migración nueva a partir de los cambios en
`prisma/schema.prisma`.

El esquema y la migración declaran diez modelos: `CatSede`, `CatArea`, `CatTurno`, `Empleado`,
`Administrador`, `BiometriaEmpleado`, `Asistencia`, `Fotografia`, `CargaMasiva` y
`AuditoriaLog`.

**Pendiente de conciliación:** `server/index.ts` usa campos y modelos que no están en ese
esquema, entre ellos `Empleado.id/nombre/sede/area`, `Asistencia.empleadoId/tipo`,
`Fotografia.data/mimeType`, `Importacion`, `ImportacionDetalle` y `SolicitudActivacion`.
También consulta al administrador por `usuario`, mientras que Prisma declara `username`.
No regeneres el cliente Prisma esperando que esas rutas funcionen sin antes alinear el
backend con `prisma/schema.prisma` y su migración.

---

## Ejecución del proyecto

Levanta el backend y el frontend a la vez, con la salida etiquetada:

```bash
npm run dev
```

Esto ejecuta `npm run server` y `vite` en paralelo. Al terminar, ambos quedan disponibles:

| Servicio | Dirección |
| --- | --- |
| Frontend | http://localhost:5173 |
| Backend | http://localhost:3001 |

El servidor de desarrollo de Vite hace *proxy* de las rutas `/api` hacia el backend, así que
el frontend solo necesita hablar con su propio origen.

Para arrancar solo una de las dos partes:

```bash
npm run server   # únicamente el backend
```

El puerto del backend está fijo en `server/index.ts` (`PORT = 3001`). Si el puerto ya está
ocupado, el proceso lo informa y termina; cambia el valor en ese archivo si hace falta.

---

## Usuarios del sistema

Hay dos tipos de usuario, con flujos separados.

**Empleado en el kiosco (sin contraseña ni número escrito).** El kiosco activa la cámara y
envía la imagen al servicio FastAPI + DeepFace. Si reconoce el rostro, obtiene el número de
empleado internamente y muestra la información del empleado y el estado de sus cuatro eventos
del día. Ese identificador se usa en las peticiones del sistema; el empleado no lo introduce
en el flujo oficial del kiosco.

**Administrador.** Accede a `/admin/login` con usuario y contraseña. El modelo `Administrador`
guarda el usuario y el hash de la contraseña; el hash nunca se devuelve en las respuestas de
la API. Al iniciar sesión, el backend emite un JWT con vigencia de 8 horas que el panel guarda
en `localStorage` y envía en la cabecera `Authorization: Bearer <token>`.

---

## Registro de asistencia

1. El kiosco captura una imagen y consulta directamente al servicio FastAPI + DeepFace; no
   solicita contraseña ni número de empleado.
2. Si no hay coincidencia, el kiosco informa que el rostro no se reconoció y permite reintentar.
   Si el empleado reconocido está `INACTIVO`, bloquea el marcaje.
3. Si está `ACTIVO`, el kiosco presenta su información y el estado de los cuatro eventos diarios.
   El empleado confirma la fotografía que acompaña el evento siguiente.

La jornada tiene una secuencia obligatoria de cuatro eventos:

```
ENTRADA → SALIDA_A_COMIDA → REGRESO_DE_COMIDA → SALIDA
```

Solo se acepta el evento que sigue al último registrado, como máximo una vez por día, y
cuando los cuatro están completos la jornada se marca como finalizada. La fecha y la hora se
toman del reloj del servidor en la zona horaria `America/Mexico_City`, no del navegador del
empleado. Un empleado `INACTIVO` recibe `403` y no puede registrar.

El código Express contiene una transacción que intenta guardar asistencia y fotografía. Sin
embargo, los campos usados por Express (`empleadoId`, `tipo`) no coinciden con los del esquema
Prisma (`numeroEmpleado`, `tipoAsistencia`); por ello, la persistencia y el control de
duplicados deben verificarse después de conciliar ambos contratos.

---

## Fotografía

El kiosco captura una fotografía por evento y la imagen se usa también para el reconocimiento
facial. La ruta Express valida el prefijo `data:image/` y una longitud mínima para el registro.

- Captura con la cámara frontal mediante `navigator.mediaDevices.getUserMedia`.
- Se dibuja el fotograma del video en un `<canvas>` y se exporta como JPEG con calidad 0.8,
  en formato data URL.
- El backend Express valida que sea un data URL con prefijo `data:image/` y de al menos 100
  caracteres.
- El cuerpo JSON admite hasta 10 MB, así que la foto viaja dentro de la misma petición.
- Express intenta almacenar `data` y `mimeType` en `Fotografia`; el esquema Prisma actual solo
  declara `rutaReferencia` y `fechaCaptura`, y modela `fotografias` como una relación de uno a
  varios. La persistencia efectiva requiere conciliar el esquema y el backend.

En el panel de administración, el botón **Ver foto** de la tabla del reportador abre la imagen
en un modal.

---

## Gestión del personal

Desde `/admin/panel`, la sección de personal permite:

- Listar y buscar empleados por número o nombre.
- Dar de alta y editar empleados (número, nombre, sede, área y estado).
- Activar o desactivar un empleado mediante `PATCH /api/empleados/:numero/estado`.
- Consultar las solicitudes de activación pendientes, que el menú muestra con un contador.
  Desde ahí se **activa** al empleado (la solicitud pasa a `ATENDIDA`) o se **cierra** la
  solicitud (pasa a `RECHAZADA` sin tocar al empleado).
- Importar empleados desde Excel y deshacer la última importación.

Un empleado con historial de asistencias no se puede eliminar: la relación está definida con
`onDelete: Restrict` precisamente para proteger ese registro.

---

## Reportador

El reportador lista las asistencias con los siguientes filtros: fecha, periodo
(desde/hasta), mes, texto libre, sede, área y tipo de evento.

- Paginación con límite configurable; por defecto 20 registros por página y un máximo de 50.
- Si no se aplica ningún filtro, la consulta devuelve el día de hoy. La exportación, en cambio,
  usa el mes actual.
- Cada fila permite **ver la fotografía**, **corregir el tipo** del evento y **eliminar** el
  registro.

Las correcciones se validan contra la secuencia: el conjunto resultante debe seguir siendo un
prefijo exacto de la jornada, sin huecos ni duplicados. La misma validación se aplica al
eliminar, sobre los registros que quedan.

---

## Importación y exportación

**Importación** (`POST /api/empleados/importar`)

- Acepta `.xlsx` y `.xls`, hasta 5 MB, en el campo `file`.
- Lee la primera hoja del libro.
- Columnas obligatorias: `Número de empleado`, `Nombre completo`, `Sede` y `Área`.
- Columna opcional: `Estado` (o `Estado (activo/inactivo)`), con valores `ACTIVO` o
  `INACTIVO`. Si se omite, el empleado se crea `ACTIVO`.
- Los encabezados se comparan sin distinguir mayúsculas, minúsculas ni acentos.
- Valida número vacío, nombre vacío y números duplicados dentro del mismo archivo.
- Devuelve el detalle de creados, actualizados y errores por fila. La operación es parcial: las
  filas válidas se guardan aunque otras fallen.

**Deshacer importación** (`POST /api/empleados/importar/deshacer`)

Solo afecta a la importación más reciente y solo si todavía no se ha deshecho. Revierte los
cambios usando el detalle guardado. Los empleados creados que ya tienen asistencias no se
borran: se informan como no revertidos.

**Exportación** (`GET /api/asistencias/exportar`)

- Devuelve un `.xlsx` con **una hoja por día**, en formato `dd-mm-aaaa`.
- Columnas: Número de empleado, Nombre completo, Sede, Área, Tipo de asistencia, Fecha y Hora.
- Acepta los mismos filtros del reportador.
- El periodo no puede superar 31 días y `desde` no puede ser posterior a `hasta`.

---

## Acceso al sistema

La API corre en el puerto 3001. El backend aplica CORS abierto y acepta JSON de hasta 10 MB.

**Públicas, sin token**

| Método | Ruta | Descripción |
| --- | --- | --- |
| `GET` | `/api/health` | Verifica que el proceso responde |
| `GET` | `/api/empleados/:numero` | Consulta un empleado por número |
| `POST` | `/api/empleados/registro` | Registro directo de un empleado nuevo (queda `INACTIVO`) |
| `POST` | `/api/solicitudes-activacion` | Solicita la activación de un empleado `INACTIVO` |
| `GET` | `/api/asistencias/hoy/:numero` | Eventos del día, para determinar el siguiente |
| `POST` | `/api/asistencias` | Registra una asistencia con fotografía |

**Protegidas, requieren `Authorization: Bearer <token>`**

| Método | Ruta | Descripción |
| --- | --- | --- |
| `POST` | `/api/admin/login` | Inicia sesión y devuelve el token |
| `GET` | `/api/admin/me` | Verifica la sesión vigente |
| `GET` | `/api/empleados` | Lista y busca empleados |
| `POST` | `/api/empleados` | Crea un empleado |
| `PUT` | `/api/empleados/:numero` | Edita un empleado |
| `PATCH` | `/api/empleados/:numero/estado` | Activa o desactiva |
| `GET` | `/api/solicitudes-activacion` | Lista las solicitudes pendientes |
| `PATCH` | `/api/solicitudes-activacion/:id/activar` | Activa al empleado y marca la solicitud atendida |
| `PATCH` | `/api/solicitudes-activacion/:id/cerrar` | Rechaza la solicitud |
| `POST` | `/api/empleados/importar` | Importa empleados desde Excel |
| `POST` | `/api/empleados/importar/deshacer` | Deshace la última importación |
| `GET` | `/api/asistencias` | Reportador con filtros y paginación |
| `GET` | `/api/asistencias/exportar` | Exporta a Excel, una hoja por día |
| `GET` | `/api/asistencias/:id/fotografia` | Devuelve la foto de un registro |
| `PATCH` | `/api/asistencias/:id` | Corrige el tipo de un registro |
| `DELETE` | `/api/asistencias/:id` | Elimina un registro |

**Rutas del frontend**

| Ruta | Contenido |
| --- | --- |
| `/` | Registro de asistencia del empleado |
| `/admin/login` | Inicio de sesión del administrador |
| `/admin/panel` | Panel de administración |

---

## Estructura del proyecto

```
.
├── prisma/
│   ├── migrations/              Migraciones versionadas de la base de datos
│   └── schema.prisma            Modelos, enums e índices
├── prisma.config.ts             Configuración de Prisma (schema, migraciones, DATABASE_URL)
├── public/                      Recursos estáticos
├── scripts/                     Scripts de prueba de integración
├── server/
│   ├── fechas.ts                Fecha y hora en el horario local de México
│   ├── index.ts                 API Express: rutas, reglas de asistencia y autenticación
│   └── seed.ts                  Datos iniciales: empleados de prueba y administrador
├── src/
│   ├── App.tsx                  Flujo público del empleado
│   ├── AdminLogin.tsx           Inicio de sesión del administrador
│   ├── AdminPanel.tsx           Panel: personal, solicitudes, reportador e importación
│   ├── index.css                Estilos globales
│   ├── App.css                  Estilos de la aplicación
│   └── main.tsx                 Punto de entrada y router
├── .env.example                 Plantilla de variables de entorno, sin secretos
├── eslint.config.js             Reglas de ESLint
├── package.json                 Dependencias y scripts
├── tsconfig.app.json            TypeScript del frontend
├── tsconfig.node.json           TypeScript de la configuración de build
└── vite.config.ts               Plugin de React y proxy de /api
```

`src/generated/prisma` no aparece en el árbol porque no se versiona: se genera con
`npx prisma generate`.

---

## Pruebas y verificación

**Verificación estática**

```bash
npm run build   # compila TypeScript y genera el bundle de producción en dist/
npm run lint    # ejecuta ESLint sobre el proyecto
```

`npm run build` ejecuta `tsc -b` sobre `tsconfig.app.json` y `tsconfig.node.json`; el backend
se ejecuta con `tsx` y no se compila en ese paso.

**Comprobación del servicio en marcha**

```bash
curl http://localhost:3001/api/health
```

Debe responder `{"ok":true}`. Para verificar la sesión del administrador hace falta un token:
inicia sesión en `POST /api/admin/login` y usa el valor devuelto en la cabecera
`Authorization`.

**Scripts de integración**

`scripts/` contiene seis scripts que se ejecutan contra el backend real, por lo que requieren
el backend levantado (`npm run server`) y la base de datos migrada. Se lanzan de forma
individual:

```bash
npx tsx scripts/test_asistencias.ts
npx tsx scripts/test_integracion.ts
npx tsx scripts/test_solicitudes.ts
npx tsx scripts/test_importacion.ts
npx tsx scripts/test_fecha_hora.ts
npx tsx scripts/test_verfoto_frontend.ts
```

Qué cubren:

| Script | Cobertura |
| --- | --- |
| `test_asistencias.ts` | Registro de los cuatro eventos, duplicados y jornada completada |
| `test_integracion.ts` | Recorrido completo, proxy de Vite y registro sin fotografía |
| `test_solicitudes.ts` | Solicitudes de activación, carrera de peticiones y protección de datos |
| `test_importacion.ts` | Importación de Excel, errores por fila y deshacer |
| `test_fecha_hora.ts` | Manejo de fecha y hora en el horario de México, en BD, API y exportación |
| `test_verfoto_frontend.ts` | Legibilidad de la fotografía y formato del data URL |

Consideraciones antes de ejecutarlos:

- Inician sesión con el usuario `admin` y la contraseña `admin123` escritas en el propio
  script. Para que funcione, el administrador debe tener esa contraseña: defínela en
  `ADMIN_PASSWORD` la primera vez que ejecutes `npm run seed`, o ajústala después.
- Necesitan los empleados de prueba que crea el seed, entre ellos el `12345` (activo) y el
  `99999` (inactivo).
- Escriben en la base de datos. `test_asistencias.ts` y `test_integracion.ts` no borran los
  datos que crean, así que conviene apuntarlos a una base de datos de pruebas.

---

## Comandos disponibles

**Definidos en `package.json`**

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Levanta backend y frontend a la vez |
| `npm run server` | Levanta solo la API con `tsx` |
| `npm run build` | Compila TypeScript y genera el bundle en `dist/` |
| `npm run lint` | Ejecuta ESLint |
| `npm run preview` | Sirve localmente el build de `dist/` |
| `npm run seed` | Carga empleados de prueba y el administrador inicial |

**Prisma**

| Comando | Qué hace |
| --- | --- |
| `npx prisma migrate deploy` | Aplica las migraciones de `prisma/migrations` |
| `npx prisma migrate dev` | Crea y aplica una migración nueva en desarrollo |
| `npx prisma generate` | Genera el cliente en `src/generated/prisma` |
| `npx prisma studio` | Abre el explorador de la base de datos |

**Otros**

| Comando | Qué hace |
| --- | --- |
| `npx tsc --noEmit` | Verificación de tipos sin generar archivos |
| `npx tsx scripts/<archivo>.ts` | Ejecuta un script de integración |

---

## Licencia

El proyecto es de uso interno y `package.json` está marcado como `private`. Todavía no se
declara una licencia pública: antes de distribuirlo, el propietario del repositorio debe
definirla y agregar el archivo correspondiente.
