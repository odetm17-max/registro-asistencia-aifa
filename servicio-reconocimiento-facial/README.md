# Servicio de reconocimiento facial AIFA

FastAPI independiente para detección/reconocimiento facial y administración de
referencias biométricas. No registra asistencia: solo identifica al empleado y
devuelve `puede_registrar_asistencia` como información para el backend principal,
que conserva la responsabilidad de los 4 eventos (RN-02).

## Seguridad (servicio interno)

Este servicio **no se expone al navegador**. Solo el backend Express lo llama,
enviando la cabecera `X-Internal-Api-Key` con el valor de `AIFA_FACIAL_API_KEY`
(la misma variable en ambos servicios, mínimo 32 caracteres aleatorios).

- Sin `AIFA_FACIAL_API_KEY` configurada, todas las rutas responden `503`.
- Con una clave ausente o incorrecta responden `401` (comparación en tiempo constante).
- `GET /health` es público pero mínimo (`ok`, `listo_para_reconocimiento`); el
  detalle solo se entrega con la clave interna.
- No hay CORS: el navegador nunca llama a este servicio.
- `/docs` y `/openapi.json` están deshabilitados salvo `AIFA_FACIAL_DOCS=1`
  (solo desarrollo).
- Escuche siempre en una interfaz privada (`--host 127.0.0.1` o la red interna
  de Docker); no publique el puerto 8000 en Internet.

## Ejecutar y abrir Swagger

Desde `servicio-reconocimiento-facial`:

```powershell
# 1) El entorno virtual debe incluir psycopg (ya declarado en requirements.txt).
#    Si no está instalado, instalar SOLO esa dependencia declarada:
.\.venv\Scripts\python.exe -m pip install "psycopg[binary]>=3.2,<4"

# 2) Iniciar el servicio
.\.venv\Scripts\python.exe -m uvicorn app:app --host 127.0.0.1 --port 8000
```

También puede usarse el Python global si ya tiene `psycopg`, `fastapi` y
`deepface`:

```powershell
python -m uvicorn app:app --host 127.0.0.1 --port 8000
```

Swagger (solo con `AIFA_FACIAL_DOCS=1`): <http://127.0.0.1:8000/docs>
(OpenAPI: <http://127.0.0.1:8000/openapi.json>).

Variables de configuración: copiar `.env.example` como `.env` o exportarlas en
el proceso. `DATABASE_URL` debe apuntar al PostgreSQL con el esquema aplicado.
`AIFA_FACIAL_DATA_DIR` define la carpeta de fotos (por defecto
`../data/biometria`). `DEEPFACE_HOME` define la caché de pesos de DeepFace;
configúrala antes de iniciar para que la descarga quede dentro del módulo.

## Estado de la base de datos y causa del HTTP 500

`get /health` consulta con `to_regclass` si existen `empleados`, `cat_areas`,
`cat_sedes` y `biometria_empleado`. En el entorno revisado, `DATABASE_URL`
apuntaba a `localhost:5432/registro_aifa` y esas cuatro tablas no existían.
Por eso `SELECT` lanzaba `psycopg.errors.UndefinedTable` (SQLSTATE `42P01`),
que **no** es `OperationalError` y antes caía en un `except Exception` genérico
que devolvía un 500 sin explicación. Ahora el error se traduce con su tipo y
SQLSTATE, y `/health` marca `tablas_requeridas_presentes: false`.

**No se crearon tablas ni se ejecutaron migraciones.** Aplicar
`prisma/migrations/20261117000000_init_v1/migration.sql` requiere autorización
explícita. Mientras tanto, los endpoints que consultan PostgreSQL responden con
un error visible en lugar de simular un "no reconocido".

## DeepFace y pesos

Modelo configurado: `VGG-Face` con detector `opencv`, métrica `cosine` y
`enforce_detection=True` para registro/reconocimiento. DeepFace 0.0.105 produce
embeddings de 4.096 dimensiones; el comentario de 128 dimensiones en la
migración corresponde a face-api.js y **no** debe usarse para cambiar el
esquema sin autorización.

Los pesos `vgg_face_weights.onnx` **no estaban presentes** durante la auditoría
(`%USERPROFILE%\.deepface\weights` vacía). No se descargaron. `/health` informa
`deepface.pesos.presentes`. Si el archivo falta, la primera comparación fallará
y el error real se devolverá en la respuesta. Configura `DEEPFACE_HOME` antes
de iniciar para controlar dónde se descargan.

## Endpoints

| Método | Ruta | Notas |
| --- | --- | --- |
| GET | `/health` | Estado real de DeepFace, pesos y esquema PostgreSQL. |
| POST | `/detectar-rostro` | JPEG/PNG/WEBP reales, máximo 5 MB. Devuelve 0 o más rostros. |
| POST | `/reconocer-rostro` | JPEG/PNG/WEBP reales, máximo 5 MB, exactamente 1 rostro. |
| POST | `/registros-fotograficos` | **Solo JPEG real**, máximo 2 MB, exactamente 1 rostro. |
| GET | `/registros-fotograficos` | Lista con `id` y `registro_id` (mismo UUID), `sede` y `estado`. |
| GET | `/registros-fotograficos/{registro_id}` | Consulta por UUID; 404 si no existe. |
| GET | `/registros-fotograficos/{registro_id}/foto` | Descarga solo el archivo asociado al UUID. |
| GET | `/empleados` | Empleados con referencias biométricas, incluyendo `sede` y `estado`. |

### Registro fotográfico

Campos de texto: `nombre`, `numero_empleado`, `area` y `sede`. Se validan como
strings estrictos: se rechazan números, decimales, booleanos, listas, objetos,
null, cadenas vacías, espacios y caracteres de control. No hay conversiones
silenciosas de tipo.

- `numero_empleado`: solo dígitos `0-9`, 1 a 50 caracteres, ceros iniciales
  conservados (longitudes del `VARCHAR(50)` real).
- `nombre`: letras (incluye acentos, ñ y diéresis), espacios, guiones y
  apóstrofes; sin números; máximo 200 caracteres (`VARCHAR(200)`).
- `area` y `sede`: letras, números, espacios y puntuación razonable
  (`-.,()/&#`); máximo 150 caracteres (`VARCHAR(150)`). Se conserva la
  mayúscula/minúscula original.

`estado` **no se toma del frontend**: aunque el cliente envíe el campo, se
ignora. El registro se guarda con el `estado` leído de PostgreSQL y
`_guardar_registro` también sobrescribe `nombre`, `area` y `sede` con los datos
de la fuente confiable. Cada foto genera un `uuid.uuid4()` propio, se guarda de
forma atómica y se agrega a `fotos_referencia` sin borrar las anteriores.

### Reconocimiento

`POST /reconocer-rostro` exige exactamente un rostro, valida firma y
decodificación de la imagen, consulta las fotos de referencia activas y compara
una por una. Un error en una foto no invalida a las demás; si todas fallan, se
propaga el último error real. La respuesta conserva el contrato existente
(`matched`, `numero_empleado`, `nombre`, `area`, `sede`, `estado`, `distancia`,
`umbral`) y añade `puede_registrar_asistencia`, que es `true` solo si hay
coincidencia **y** el estado consultado es `ACTIVO`.

### Compatibilidad con el frontend

El frontend usa `VITE_FACE_API_URL`, `apiReconocerRostro` y
`apiRegistrarFotoBiometrica`. Los nombres de campos y el contrato de
reconocimiento se mantienen; los campos añadidos son ignorados por el
validador del cliente. El cliente envía un campo `estado` adicional que ahora se
ignora de forma segura.

Pendiente de autorización (requiere cambios en React, fuera de este módulo):

1. `toBiometricPhotoFile` envía WEBP tal cual; el registro facial ahora exige
   JPEG real. El frontend debe convertir WEBP a JPEG antes de enviarlo.
2. La tarjeta del kiosko (`src/components/kiosk/WebcamCapture.tsx`) muestra
   `sede` y el texto `INACTIVO`. Debe mostrarse solo nombre, número de empleado
   y área; el estado debe bloquear internamente sin aparecer en la tarjeta.
3. La autenticación/autorización de la API y la protección de las fotos debe
   coordinarse con el backend principal; CORS no autentica clientes.

## Seguridad implementada en este módulo

- Verificación de firma de archivo y decodificación real con OpenCV; límite de
  5 MB para capturas y 2 MB para registros; dimensión máxima 8.000 px.
- Paths de fotografía restringidos a nombre de archivo (sin `..` ni rutas
  relativas) y validación de referencias JSON con forma esperada.
- Escritura atómica de la imagen y eliminación solo del archivo creado en la
  operación si falla la transacción; nunca se borran fotos existentes.
- Orígenes CORS explícitos; sin credenciales en el navegador.
- Errores de PostgreSQL tipados (503 para conexión, 500 con SQLSTATE para
  esquema ausente) sin ocultar la excepción real.

Antes de usar fotografías reales, define controles de acceso, aviso,
conservación, respaldo y eliminación de datos biométricos.
