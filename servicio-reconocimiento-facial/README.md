# Servicio de reconocimiento facial AIFA

## Ejecutar y abrir Swagger

Desde este directorio, activa el entorno virtual e inicia FastAPI:

```powershell
.\.venv\Scripts\Activate.ps1
python -m uvicorn app:app --reload
```

Abre <http://127.0.0.1:8000/docs> para probar la API.

El servicio permite por defecto peticiones desde el administrador y Kiosko
locales (`localhost`/`127.0.0.1`, HTTP y HTTPS, puertos 5173/5174 y 4173/4174).
Para otros orígenes, configura `AIFA_FACIAL_CORS_ORIGINS` en el entorno del
proceso FastAPI con una lista de orígenes exactos separados por comas. El
frontend usa `VITE_FACE_API_URL`; en desarrollo local usa
`http://localhost:8000` por defecto.

## Usar desde varios dispositivos en una nube privada

Todos los clientes deben apuntar a **una misma instancia** de FastAPI. No uses
`localhost` en el frontend desplegado: en el navegador de cada dispositivo,
`localhost` apunta a ese mismo dispositivo, no al servidor compartido.

1. Despliega FastAPI en una dirección privada alcanzable por la VPN, con HTTPS,
   y arráncalo en el contenedor/host con `uvicorn app:app --host 0.0.0.0 --port 8000`.
2. Configura `VITE_FACE_API_URL` al construir el frontend con la URL privada HTTPS
   de FastAPI, por ejemplo `https://facial.interno.example`. Luego reconstruye
   Admin y Kiosko (`npm run build`); Vite incorpora esta variable durante el build.
3. Configura `AIFA_FACIAL_CORS_ORIGINS` en el servicio FastAPI con los orígenes
   HTTPS exactos desde los que se servirán Admin y Kiosko, separados por comas.
4. Configura `DATABASE_URL` para que FastAPI acceda al mismo PostgreSQL que Express.
   Asigna `AIFA_FACIAL_DATA_DIR` a una carpeta persistente y respaldada para las
   imágenes. El valor predeterminado es `data/biometria`; en varias instancias,
   comparte ese volumen además de PostgreSQL.

FastAPI puede iniciar sin conexión a la base, pero el registro y reconocimiento
biométricos necesitan acceso válido a PostgreSQL. Si la conexión o autenticación
falla, esos endpoints responden HTTP 503 y los datos no se guardan localmente.

La cámara del navegador en dispositivos remotos requiere un origen HTTPS. Mantén
el servicio accesible solo por la VPN/red privada y restringe su acceso en la
red/firewall: CORS no autentica clientes. Esta API aún no implementa autenticación
propia; no la publiques directamente en Internet.

## Probar el guardado de una foto

En `POST /registros-fotograficos`, carga un JPEG o WEBP de hasta 2 MB y completa:

- `nombre`
- `numero_empleado`
- `area`
- `sede` (obligatorio, texto)
- `estado`: `ACTIVO` o `INACTIVO`

El servicio verifica que la imagen contenga exactamente un rostro, comprueba que
el empleado exista en PostgreSQL y guarda el descriptor y la referencia de la foto
en `biometria_empleado`. La imagen se guarda en la carpeta central. Al registrar
otra foto del mismo empleado, se agrega una referencia sin borrar las anteriores.

## Reconocer un rostro en el kiosco

`POST /reconocer-rostro` recibe el archivo en el campo `file` (JPEG, WEBP o PNG,
hasta 5 MB), exige exactamente un rostro y lo compara con las fotos referenciadas
por registros biométricos activos en PostgreSQL. Devuelve `matched`,
`numero_empleado`, `nombre`,
`distancia` y `umbral`; cuando no hay coincidencia, los datos del empleado son
nulos. También incluye área, sede y estado para que el kiosco pueda bloquear
empleados inactivos. Los datos del empleado se consultan desde el padrón PostgreSQL.

Después puedes consultar los registros con `GET /registros-fotograficos`, ver
uno con `GET /registros-fotograficos/{registro_id}` y descargar su foto con
`GET /registros-fotograficos/{registro_id}/foto`.

`GET /empleados` lista una entrada por número de empleado con referencias
biométricas, incluyendo el total de fotos y la fecha de la más reciente. Los datos
del empleado se consultan desde PostgreSQL.

## Probar con el empleado `159487`

Cuando `DATABASE_URL` tenga acceso válido a PostgreSQL, confirma que el empleado
exista en el padrón. Registra una foto nueva desde Admin y después captura ese
rostro en Kiosko; debe identificarlo y continuar con el flujo de asistencia
existente.

Antes de usar fotografías reales, define controles de acceso, aviso, conservación,
respaldo y eliminación de los datos biométricos.
