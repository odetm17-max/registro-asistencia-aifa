# Servicio de reconocimiento facial AIFA

## Ejecutar y abrir Swagger

Desde este directorio, activa el entorno virtual e inicia FastAPI:

```powershell
.\.venv\Scripts\Activate.ps1
python -m uvicorn app:app --reload
```

Abre <http://127.0.0.1:8000/docs> para probar la API.

## Probar el guardado de una foto

En `POST /registros-fotograficos`, carga un JPEG o WEBP de hasta 2 MB y completa:

- `nombre`
- `numero_empleado`
- `area`
- `sede` (obligatorio, texto)
- `estado`: `ACTIVO` o `INACTIVO`

El servicio verifica que la imagen contenga exactamente un rostro, asigna un UUID
y guarda el archivo junto con sus metadatos. Cada carga crea un registro nuevo,
incluso si el número de empleado ya se había usado.

Después puedes consultar los registros con `GET /registros-fotograficos`, ver
uno con `GET /registros-fotograficos/{registro_id}` y descargar su foto con
`GET /registros-fotograficos/{registro_id}/foto`.

`GET /empleados` lista una entrada por número de empleado con fotos registradas,
usando los datos de su foto más reciente e incluyendo el total de fotos. Este
endpoint consulta el almacenamiento local del servicio, no el padrón de PostgreSQL.

Para pruebas locales, los metadatos quedan en `data/registros_fotograficos.sqlite3`
y las imágenes en `data/fotos/`. Se puede cambiar la ubicación definiendo
`AIFA_FACIAL_DATA_DIR`.

Este almacenamiento local es para probar el servicio desde Swagger; no reemplaza
PostgreSQL ni la autenticación administrativa del sistema. No lo expongas a la
red ni uses fotografías reales en producción sin definir previamente controles
de acceso, aviso, conservación y eliminación de datos biométricos.