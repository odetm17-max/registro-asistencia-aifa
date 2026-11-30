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

## Modelo biométrico

| Parte | Elección | Motivo |
| --- | --- | --- |
| Detector | `yunet` (ONNX) | Detecta rostros girados mejor que Haar (`opencv`) y entrega los ojos para alinear. |
| Embedding | `Facenet512` (512 dims, ONNX) | Mejor separación entre personas con poses laterales que `VGG-Face`. |
| Métrica | `cosine` sobre vectores L2-normalizados | Distancia = 1 − producto punto. |
| Umbral | `0.30` (reconocimiento y duplicados) | Valor calibrado de DeepFace para Facenet512/cosine; estricto. |
| Margen | `0.08` | En asistencia, si el 2.º empleado queda a menos de 0.08 del 1.º, no se reconoce a nadie. |

**Por qué se cambió.** Con `VGG-Face` + `opencv` (umbral 0.68), el Paso 2 del
enrolamiento (rostro girado) de una persona nueva coincidió con el empleado
30432 y se rechazó como duplicado. Medición sobre las fotos reales enroladas
(pares de poses frontal/laterales):

| Modelo | Misma persona (máx.) | Personas distintas (mín.) | Margen |
| --- | --- | --- | --- |
| VGG-Face + opencv (anterior) | 0.615 | 0.708 (umbral 0.68) | +0.09 |
| ArcFace + yunet | 0.557 | 0.655 | +0.10 |
| **Facenet512 + yunet** | **0.332** | **0.602** | **+0.27** |

Es una muestra pequeña (2 empleados, 10 fotos). Al tener más empleados enrolados,
recalibra con `python reindexar_embeddings.py --solo-calibrar` y, si hace falta,
ajusta `AIFA_FACIAL_UMBRAL_RECONOCIMIENTO`, `AIFA_FACIAL_UMBRAL_DUPLICADO` y
`AIFA_FACIAL_MARGEN_AMBIGUEDAD` (rango permitido 0.10–0.45 / 0–0.30).

**Rostros detectados.** Cuentan los de confianza YuNet ≥ 0.90 y lado ≥ 40 px.

- 0 rostros → `422` "No se detectó un rostro nítido…" (registro y reconocimiento).
- Más de 1 en el **registro** → `422` "Se detectó más de un rostro en la imagen.
  Asegúrate de que solo la persona a registrar esté frente a la cámara."
- Más de 1 en el **reconocimiento** → se usa solo el rostro principal (mayor
  área, penalizando los alejados del centro); las personas al fondo se ignoran.

El embedding se calcula del **rostro recortado y alineado** (no de la escena),
replicando el preprocesamiento de `DeepFace.represent`.

**Pesos.** `facenet512_weights.onnx` y `face_detection_yunet_2023mar.onnx` en
`<DEEPFACE_HOME>/.deepface/weights` (por defecto la carpeta personal). En Docker
se descargan al construir la imagen. `/health` (con la clave interna) informa
modelo, detector, umbrales y si los pesos están presentes.

### Descriptores guardados (`face_descriptor`)

Cada referencia guarda su vector en `biometria_empleado.face_descriptor` (JSONB,
sin cambio de esquema):

```json
{"version": 2, "modelo": "Facenet512", "detector": "yunet", "metrica": "cosine",
 "vectores": [{"referencia_id": "<id de fotos_referencia>", "vector": [512 floats]}]}
```

Reconocer y validar duplicados es un producto matricial contra estos vectores:
ya no se ejecuta `DeepFace.verify` foto por foto (que re-detectaba y re-calculaba
ambas imágenes en cada comparación). Los vectores se mantienen en caché en
memoria y solo se vuelven a leer cuando cambia `updated_at` de la fila; nombre y
estado se consultan siempre.

**Migración desde VGG-Face.** Los descriptores anteriores (arreglo de 4096
floats) se ignoran y cada foto se recalcula **una sola vez** desde disco. Tras
desplegar, ejecuta:

```bash
python reindexar_embeddings.py                # local (.venv)
docker compose exec facial python reindexar_embeddings.py   # Docker
```

Si no se ejecuta, el recálculo ocurre en la primera petición (más lenta). Una
foto antigua en la que YuNet no encuentra rostro queda marcada `sin_rostro` y no
participa; conviene volver a enrolar a ese empleado.

## Endpoints

| Método | Ruta | Notas |
| --- | --- | --- |
| GET | `/health` | Estado real de DeepFace, pesos y esquema PostgreSQL. |
| POST | `/detectar-rostro` | JPEG/PNG/WEBP reales, máximo 5 MB. Devuelve 0 o más rostros. |
| POST | `/reconocer-rostro` | JPEG/PNG/WEBP reales, máximo 5 MB; usa el rostro principal. |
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

`POST /reconocer-rostro` valida firma y decodificación, toma el rostro
principal, calcula su vector y lo compara con los vectores guardados de las
referencias activas. Hay coincidencia solo si la distancia mínima es ≤ umbral
**y** supera al segundo empleado por el margen de ambigüedad. La respuesta
conserva el contrato (`matched`, `numero_empleado`, `nombre`, `area`, `sede`,
`estado`, `distancia`, `umbral`, `puede_registrar_asistencia`), que es `true`
solo si hay coincidencia **y** el estado en PostgreSQL es `ACTIVO`.

### Duplicados en el registro

Antes de guardar una pose, su vector se compara con las referencias de **otros**
empleados (incluidos inactivos). Si alguna queda a distancia ≤
`AIFA_FACIAL_UMBRAL_DUPLICADO` → `409`. Si una referencia ajena no se puede
verificar (archivo ausente) → `503` y no se guarda nada (fail closed).

### Integración

El navegador **no** llama a este servicio: Express es el único cliente (cabecera
`X-Internal-Api-Key`) y reenvía los `detail` de error al Kiosco.



## Seguridad implementada en este módulo

- Verificación de firma de archivo y decodificación real con OpenCV; límite de
  5 MB para capturas y 2 MB para registros; dimensión máxima 8.000 px.
- Paths de fotografía restringidos a nombre de archivo (sin `..` ni rutas
  relativas) y validación de referencias JSON con forma esperada.
- Escritura atómica de la imagen y eliminación solo del archivo creado en la
  operación si falla la transacción; nunca se borran fotos existentes.
- Sin CORS ni `/docs` públicos: solo Express (cabecera `X-Internal-Api-Key`)
  puede llamar al servicio; `/health` público solo dice si está listo.
- Errores de PostgreSQL tipados (503 para conexión, 500 con SQLSTATE para
  esquema ausente) sin ocultar la excepción real.

Antes de usar fotografías reales, define controles de acceso, aviso,
conservación, respaldo y eliminación de datos biométricos.
