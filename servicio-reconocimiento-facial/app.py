"""
Servicio de reconocimiento facial para el sistema AIFA.
"""

import asyncio
import logging
import os
import uuid
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from dotenv import load_dotenv
from pydantic import BaseModel
from deepface import DeepFace
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

app = FastAPI(
    title="AIFA - Reconocimiento Facial",
    description="Detección facial con referencias biométricas centralizadas en PostgreSQL.",
    version="1.2.0",
)

cors_origins = [
    origin.strip()
    for origin in os.getenv(
        "AIFA_FACIAL_CORS_ORIGINS",
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:5174,http://127.0.0.1:5174,"
        "http://localhost:4173,http://127.0.0.1:4173,"
        "http://localhost:4174,http://127.0.0.1:4174,"
        "https://localhost:5173,https://127.0.0.1:5173,"
        "https://localhost:5174,https://127.0.0.1:5174,"
        "https://localhost:4173,https://127.0.0.1:4173,"
        "https://localhost:4174,https://127.0.0.1:4174",
    ).split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_IMAGE_SIZE = 5 * 1024 * 1024
MAX_RECORD_IMAGE_SIZE = 2 * 1024 * 1024

ALLOWED_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp"
}
RECORD_IMAGE_TYPES = {
    "image/jpeg": (b"\xff\xd8\xff", ".jpg"),
    "image/webp": (b"RIFF", ".webp"),
}

DATA_DIR = Path(
    os.getenv("AIFA_FACIAL_DATA_DIR", str(PROJECT_ROOT / "data" / "biometria"))
).resolve()
PHOTOS_DIR = DATA_DIR / "fotos"


class RegistroFotografico(BaseModel):
    id: str
    nombre: str
    numero_empleado: str
    area: str
    sede: str
    estado: Literal["ACTIVO", "INACTIVO"]
    archivo: str
    tipo_archivo: str
    rostros_detectados: int
    creado_en: str


class EmpleadoRegistrado(BaseModel):
    numero_empleado: str
    nombre: str
    area: str
    sede: str
    estado: Literal["ACTIVO", "INACTIVO"]
    total_fotos: int
    ultima_foto_en: str


class ResultadoReconocimiento(BaseModel):
    matched: bool
    numero_empleado: str | None = None
    nombre: str | None = None
    area: str | None = None
    sede: str | None = None
    estado: Literal["ACTIVO", "INACTIVO"] | None = None
    distancia: float | None = None
    umbral: float | None = None


def _database_url() -> str:
    value = os.getenv("DATABASE_URL")
    if not value:
        raise RuntimeError("DATABASE_URL no está configurada para el servicio facial.")

    parsed = urlsplit(value)
    if parsed.scheme not in {"postgres", "postgresql"}:
        raise RuntimeError("DATABASE_URL debe usar el esquema PostgreSQL.")

    query = [(key, item) for key, item in parse_qsl(parsed.query) if key != "schema"]
    return urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urlencode(query), parsed.fragment)
    )


def _connect_database():
    return psycopg.connect(_database_url(), row_factory=dict_row)


def _employee_select():
    return """
        SELECT
            empleado.numero_empleado,
            empleado.nombre_completo AS nombre,
            COALESCE(area.nombre, 'General') AS area,
            COALESCE(sede.nombre, 'Sede Central') AS sede,
            empleado.estado::text AS estado
        FROM empleados AS empleado
        LEFT JOIN cat_areas AS area ON area.id = empleado.area_id
        LEFT JOIN cat_sedes AS sede ON sede.id = empleado.sede_id
    """


def _extraer_rostros(contenido: bytes) -> list:
    return DeepFace.extract_faces(
        img_path=BytesIO(contenido),
        detector_backend="opencv",
        enforce_detection=True,
        align=True,
    )


def _generar_descriptor(contenido: bytes) -> list[float]:
    representaciones = DeepFace.represent(
        img_path=BytesIO(contenido),
        model_name="VGG-Face",
        detector_backend="opencv",
        enforce_detection=True,
        align=True,
    )
    if len(representaciones) != 1:
        raise ValueError("La fotografía debe contener exactamente un rostro.")
    return [float(valor) for valor in representaciones[0]["embedding"]]


def _guardar_registro(
    registro: dict,
    contenido: bytes,
    extension: str,
    descriptor: list[float],
) -> dict:
    PHOTOS_DIR.mkdir(parents=True, exist_ok=True)
    archivo = f"{uuid.uuid4()}{extension}"
    ruta_foto = PHOTOS_DIR / archivo
    ruta_temporal = PHOTOS_DIR / f".{archivo}.tmp"
    referencia = {
        "id": registro["id"],
        "archivo": archivo,
        "tipo_archivo": registro["tipo_archivo"],
        "creado_en": registro["creado_en"],
    }

    try:
        ruta_temporal.write_bytes(contenido)
        ruta_temporal.replace(ruta_foto)

        with _connect_database() as connection:
            empleado = connection.execute(
                _employee_select()
                + " WHERE empleado.numero_empleado = %s FOR UPDATE OF empleado",
                (registro["numero_empleado"],),
            ).fetchone()
            if not empleado:
                raise LookupError("El empleado no existe en PostgreSQL.")

            biometria = connection.execute(
                """
                SELECT fotos_referencia
                FROM biometria_empleado
                WHERE numero_empleado = %s
                FOR UPDATE
                """,
                (registro["numero_empleado"],),
            ).fetchone()
            referencias = list(biometria["fotos_referencia"] or []) if biometria else []
            referencias.append(referencia)
            connection.execute(
                """
                INSERT INTO biometria_empleado (
                    numero_empleado, face_descriptor, fotos_referencia, activa
                ) VALUES (%s, %s, %s, TRUE)
                ON CONFLICT (numero_empleado) DO UPDATE SET
                    face_descriptor = EXCLUDED.face_descriptor,
                    fotos_referencia = EXCLUDED.fotos_referencia,
                    activa = TRUE
                """,
                (
                    registro["numero_empleado"],
                    Jsonb(descriptor),
                    Jsonb(referencias),
                ),
            )
    except Exception:
        if ruta_temporal.exists():
            ruta_temporal.unlink()
        if ruta_foto.exists():
            ruta_foto.unlink()
        raise

    return {
        **registro,
        "nombre": empleado["nombre"],
        "area": empleado["area"],
        "sede": empleado["sede"],
        "estado": empleado["estado"],
        "archivo": archivo,
    }


def _obtener_registro(registro_id: str) -> dict | None:
    registros = _consultar_registros(registro_id=registro_id)
    return registros[0] if registros else None


def _consultar_registros(
    limit: int | None = None,
    offset: int = 0,
    registro_id: str | None = None,
) -> list[dict]:
    query = """
        SELECT
            referencia.value->>'id' AS id,
            empleado.nombre_completo AS nombre,
            empleado.numero_empleado,
            COALESCE(area.nombre, 'General') AS area,
            COALESCE(sede.nombre, 'Sede Central') AS sede,
            empleado.estado::text AS estado,
            referencia.value->>'archivo' AS archivo,
            referencia.value->>'tipo_archivo' AS tipo_archivo,
            1 AS rostros_detectados,
            referencia.value->>'creado_en' AS creado_en
        FROM biometria_empleado AS biometria
        JOIN empleados AS empleado
            ON empleado.numero_empleado = biometria.numero_empleado
        LEFT JOIN cat_areas AS area ON area.id = empleado.area_id
        LEFT JOIN cat_sedes AS sede ON sede.id = empleado.sede_id
        CROSS JOIN LATERAL jsonb_array_elements(
            COALESCE(biometria.fotos_referencia, '[]'::jsonb)
        ) AS referencia(value)
    """
    parameters: list[object] = []
    if registro_id is not None:
        query += " WHERE referencia.value->>'id' = %s"
        parameters.append(registro_id)
    query += " ORDER BY referencia.value->>'creado_en' DESC, referencia.value->>'id' DESC"
    if limit is not None:
        query += " LIMIT %s OFFSET %s"
        parameters.extend((limit, offset))

    with _connect_database() as connection:
        row = connection.execute(
            query,
            parameters,
        ).fetchall()
    return [dict(item) for item in row]


def _listar_registros(limit: int, offset: int) -> list[dict]:
    return _consultar_registros(limit=limit, offset=offset)


def _listar_empleados() -> list[dict]:
    with _connect_database() as connection:
        rows = connection.execute(
            """
            SELECT
                empleado.numero_empleado,
                empleado.nombre_completo AS nombre,
                COALESCE(area.nombre, 'General') AS area,
                COALESCE(sede.nombre, 'Sede Central') AS sede,
                empleado.estado::text AS estado,
                biometria.fotos_referencia
            FROM empleados AS empleado
            LEFT JOIN cat_areas AS area ON area.id = empleado.area_id
            LEFT JOIN cat_sedes AS sede ON sede.id = empleado.sede_id
            JOIN biometria_empleado AS biometria
                ON biometria.numero_empleado = empleado.numero_empleado
            WHERE biometria.fotos_referencia IS NOT NULL
            ORDER BY empleado.nombre_completo, empleado.numero_empleado
            """
        ).fetchall()
        empleados = []
        for empleado in rows:
            referencias = empleado["fotos_referencia"] or []
            ultima_foto = max(
                (referencia.get("creado_en", "") for referencia in referencias),
                default="",
            )
            empleados.append(
                {
                    "numero_empleado": empleado["numero_empleado"],
                    "nombre": empleado["nombre"],
                    "area": empleado["area"],
                    "sede": empleado["sede"],
                    "estado": empleado["estado"],
                    "total_fotos": len(referencias),
                    "ultima_foto_en": ultima_foto,
                }
            )
    return empleados


def _listar_fotos_para_reconocimiento() -> list[dict]:
    with _connect_database() as connection:
        rows = connection.execute(
            """
            SELECT
                empleado.numero_empleado,
                empleado.nombre_completo AS nombre,
                COALESCE(area.nombre, 'General') AS area,
                COALESCE(sede.nombre, 'Sede Central') AS sede,
                empleado.estado::text AS estado,
                biometria.fotos_referencia
            FROM empleados AS empleado
            LEFT JOIN cat_areas AS area ON area.id = empleado.area_id
            LEFT JOIN cat_sedes AS sede ON sede.id = empleado.sede_id
            JOIN biometria_empleado AS biometria
                ON biometria.numero_empleado = empleado.numero_empleado
            WHERE biometria.activa = TRUE
            ORDER BY empleado.numero_empleado
            """
        ).fetchall()
        registros = []
        for empleado in rows:
            referencias = empleado["fotos_referencia"] or []
            for referencia in referencias:
                registros.append(
                    {
                        key: value
                        for key, value in empleado.items()
                        if key != "fotos_referencia"
                    }
                    | referencia
                )

    return registros


def _reconocer_fotografia(contenido: bytes) -> dict:
    mejor_resultado: dict | None = None

    for registro in _listar_fotos_para_reconocimiento():
        archivo = registro["archivo"]
        if Path(archivo).name != archivo:
            logging.warning("Se omitió una ruta de foto inválida: %s", archivo)
            continue

        ruta_foto = PHOTOS_DIR / archivo
        if not ruta_foto.is_file():
            logging.warning("No existe la foto registrada: %s", archivo)
            continue

        comparacion = DeepFace.verify(
            img1_path=BytesIO(contenido),
            img2_path=str(ruta_foto),
            model_name="VGG-Face",
            detector_backend="opencv",
            distance_metric="cosine",
            align=True,
        )
        distancia = float(comparacion["distance"])
        resultado = {
            **registro,
            "matched": bool(comparacion["verified"]),
            "distancia": distancia,
            "umbral": float(comparacion["threshold"]),
        }

        if mejor_resultado is None or distancia < mejor_resultado["distancia"]:
            mejor_resultado = resultado

    if mejor_resultado is None:
        return {
            "matched": False,
            "numero_empleado": None,
            "nombre": None,
            "area": None,
            "sede": None,
            "estado": None,
            "distancia": None,
            "umbral": None,
        }

    if not mejor_resultado["matched"]:
        return {
            "matched": False,
            "numero_empleado": None,
            "nombre": None,
            "area": None,
            "sede": None,
            "estado": None,
            "distancia": mejor_resultado["distancia"],
            "umbral": mejor_resultado["umbral"],
        }

    return {
        clave: mejor_resultado[clave]
        for clave in (
            "matched",
            "numero_empleado",
            "nombre",
            "area",
            "sede",
            "estado",
            "distancia",
            "umbral",
        )
    }


PHOTOS_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/health")
def health():
    """Comprueba el estado del servicio."""
    return {
        "ok": True,
        "servicio": "reconocimiento-facial",
        "deepface": "cargado correctamente"
    }


@app.post("/detectar-rostro")
async def detectar_rostro(file: UploadFile = File(...)):
    """Detecta rostros en una fotografía."""

    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(
            status_code=415,
            detail="Formato no permitido. Utiliza JPG, PNG o WEBP."
        )

    contenido = await file.read(MAX_IMAGE_SIZE + 1)
    await file.close()

    if not contenido:
        raise HTTPException(
            status_code=400,
            detail="La imagen está vacía."
        )

    if len(contenido) > MAX_IMAGE_SIZE:
        raise HTTPException(
            status_code=413,
            detail="La imagen supera el límite de 5 MB."
        )

    try:
        rostros = await asyncio.to_thread(_extraer_rostros, contenido)

        resultados = []

        for rostro in rostros:
            area = rostro["facial_area"]

            resultados.append({
                "confianza": float(rostro["confidence"]),
                "ubicacion": {
                    "x": int(area["x"]),
                    "y": int(area["y"]),
                    "ancho": int(area["w"]),
                    "alto": int(area["h"])
                }
            })

        return {
            "ok": True,
            "rostros_detectados": len(resultados),
            "rostros": resultados
        }

    except Exception as error:
        logging.exception("Error durante la detección facial")

        raise HTTPException(
            status_code=422,
            detail="No se pudo detectar un rostro en la imagen."
        ) from error


@app.post(
    "/reconocer-rostro",
    response_model=ResultadoReconocimiento,
    tags=["Reconocimiento facial"],
    summary="Comparar una fotografía contra los registros faciales",
)
async def reconocer_rostro(file: UploadFile = File(...)):
    tipo_archivo = file.content_type or ""
    firmas = {
        "image/jpeg": lambda contenido: contenido.startswith(b"\xff\xd8\xff"),
        "image/png": lambda contenido: contenido.startswith(b"\x89PNG\r\n\x1a\n"),
        "image/webp": lambda contenido: (
            len(contenido) >= 12
            and contenido[:4] == b"RIFF"
            and contenido[8:12] == b"WEBP"
        ),
    }
    validar_firma = firmas.get(tipo_archivo)
    if validar_firma is None:
        await file.close()
        raise HTTPException(
            status_code=415,
            detail="Formato no permitido. Utiliza JPEG, WEBP o PNG.",
        )

    try:
        contenido = await file.read(MAX_IMAGE_SIZE + 1)
    finally:
        await file.close()

    if not contenido:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")
    if len(contenido) > MAX_IMAGE_SIZE:
        raise HTTPException(
            status_code=413,
            detail="La imagen supera el límite de 5 MB.",
        )
    if not validar_firma(contenido):
        raise HTTPException(
            status_code=415,
            detail="El contenido de la imagen no coincide con su formato declarado.",
        )

    try:
        rostros = await asyncio.to_thread(_extraer_rostros, contenido)
    except Exception as error:
        logging.exception("Error al detectar el rostro para reconocimiento")
        raise HTTPException(
            status_code=422,
            detail="No se pudo detectar un rostro en la imagen.",
        ) from error

    if len(rostros) == 0:
        raise HTTPException(
            status_code=422,
            detail="No se detectó ningún rostro en la imagen.",
        )
    if len(rostros) != 1:
        raise HTTPException(
            status_code=422,
            detail=f"La imagen debe contener exactamente un rostro; se detectaron {len(rostros)}.",
        )

    try:
        return await asyncio.to_thread(_reconocer_fotografia, contenido)
    except psycopg.OperationalError as error:
        logging.exception("No se pudo conectar con PostgreSQL durante el reconocimiento")
        raise HTTPException(
            status_code=503,
            detail="PostgreSQL no está disponible o rechazó las credenciales. Verifica DATABASE_URL.",
        ) from error
    except Exception as error:
        logging.exception("Error al comparar el rostro con los registros")
        raise HTTPException(
            status_code=500,
            detail="No se pudo completar el reconocimiento facial.",
        ) from error


@app.post(
    "/registros-fotograficos",
    response_model=RegistroFotografico,
    status_code=201,
    tags=["Registros fotográficos"],
    summary="Guardar una foto JPEG/WEBP con los datos del empleado",
)
async def registrar_fotografia(
    file: UploadFile = File(..., description="Foto JPEG o WEBP, máximo 2 MB."),
    nombre: str = Form(..., description="Nombre completo del empleado."),
    numero_empleado: str = Form(..., description="Número único del empleado."),
    area: str = Form(..., description="Área del empleado."),
    sede: str = Form(..., min_length=1, description="Sede del empleado (texto obligatorio)."),
    estado: Literal["ACTIVO", "INACTIVO"] = Form(
        "ACTIVO", description="Estado operativo del empleado."
    ),
):
    campos = {
        "nombre": nombre,
        "numero_empleado": numero_empleado,
        "area": area,
        "sede": sede,
    }

    if not all(isinstance(valor, str) for valor in (*campos.values(), estado)):
        await file.close()
        raise HTTPException(
            status_code=422,
            detail="Nombre, número de empleado, área, sede y estado deben ser texto.",
        )
    if estado not in {"ACTIVO", "INACTIVO"}:
        await file.close()
        raise HTTPException(status_code=422, detail="Estado debe ser ACTIVO o INACTIVO.")

    campos_limpios = {clave: valor.strip() for clave, valor in campos.items()}

    if any(not valor for valor in campos_limpios.values()):
        await file.close()
        raise HTTPException(
            status_code=400,
            detail="Nombre, número de empleado, área y sede son obligatorios.",
        )

    tipo_archivo = file.content_type or ""
    tipo_configuracion = RECORD_IMAGE_TYPES.get(tipo_archivo)
    if not tipo_configuracion:
        await file.close()
        raise HTTPException(
            status_code=415,
            detail="Formato no permitido. Utiliza JPEG o WEBP.",
        )

    try:
        contenido = await file.read(MAX_RECORD_IMAGE_SIZE + 1)
    finally:
        await file.close()

    if not contenido:
        raise HTTPException(status_code=400, detail="La imagen está vacía.")

    if len(contenido) > MAX_RECORD_IMAGE_SIZE:
        raise HTTPException(
            status_code=413,
            detail="La imagen supera el límite de 2 MB.",
        )

    firma, extension = tipo_configuracion
    formato_valido = contenido.startswith(firma)
    if tipo_archivo == "image/webp":
        formato_valido = (
            len(contenido) >= 12
            and contenido[:4] == b"RIFF"
            and contenido[8:12] == b"WEBP"
        )

    if not formato_valido:
        raise HTTPException(
            status_code=415,
            detail="El contenido de la imagen no coincide con su formato declarado.",
        )

    try:
        rostros = await asyncio.to_thread(_extraer_rostros, contenido)
    except Exception as error:
        logging.exception("Error al validar la foto del registro")
        raise HTTPException(
            status_code=422,
            detail="No se pudo detectar un rostro en la imagen.",
        ) from error

    if len(rostros) != 1:
        raise HTTPException(
            status_code=422,
            detail="La fotografía debe contener exactamente un rostro.",
        )

    try:
        descriptor = await asyncio.to_thread(_generar_descriptor, contenido)
    except Exception as error:
        logging.exception("Error al generar el descriptor biométrico")
        raise HTTPException(
            status_code=422,
            detail="No se pudo generar la referencia biométrica de la fotografía.",
        ) from error

    registro = {
        "id": str(uuid.uuid4()),
        **campos_limpios,
        "estado": estado,
        "tipo_archivo": tipo_archivo,
        "rostros_detectados": len(rostros),
        "creado_en": datetime.now(timezone.utc).isoformat(),
    }

    try:
        guardado = await asyncio.to_thread(
            _guardar_registro,
            registro,
            contenido,
            extension,
            descriptor,
        )
    except LookupError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except psycopg.OperationalError as error:
        logging.exception("No se pudo conectar con PostgreSQL al guardar la referencia")
        raise HTTPException(
            status_code=503,
            detail="PostgreSQL no está disponible o rechazó las credenciales. Verifica DATABASE_URL.",
        ) from error
    except Exception as error:
        logging.exception("Error al guardar el registro fotográfico")
        raise HTTPException(
            status_code=500,
            detail="No se pudo guardar el registro fotográfico.",
        ) from error

    return guardado


@app.get(
    "/registros-fotograficos",
    response_model=list[RegistroFotografico],
    tags=["Registros fotográficos"],
    summary="Listar registros fotográficos",
)
async def listar_registros_fotograficos(
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
):
    return await asyncio.to_thread(_listar_registros, limit, offset)


@app.get(
    "/empleados",
    response_model=list[EmpleadoRegistrado],
    tags=["Empleados"],
    summary="Listar empleados con fotografías registradas",
)
async def listar_empleados():
    return await asyncio.to_thread(_listar_empleados)


@app.get(
    "/registros-fotograficos/{registro_id}",
    response_model=RegistroFotografico,
    tags=["Registros fotográficos"],
    summary="Consultar un registro por su ID",
)
async def consultar_registro_fotografico(registro_id: str):
    registro = await asyncio.to_thread(_obtener_registro, registro_id)
    if not registro:
        raise HTTPException(status_code=404, detail="Registro fotográfico no encontrado.")
    return registro


@app.get(
    "/registros-fotograficos/{registro_id}/foto",
    tags=["Registros fotográficos"],
    summary="Descargar la foto asociada al registro",
)
async def obtener_fotografia(registro_id: str):
    registro = await asyncio.to_thread(_obtener_registro, registro_id)
    if not registro:
        raise HTTPException(status_code=404, detail="Registro fotográfico no encontrado.")

    archivo = registro["archivo"]
    if Path(archivo).name != archivo:
        raise HTTPException(status_code=404, detail="El archivo de la fotografía no existe.")

    ruta_foto = PHOTOS_DIR / archivo
    if not ruta_foto.is_file():
        raise HTTPException(status_code=404, detail="El archivo de la fotografía no existe.")

    return FileResponse(
        ruta_foto,
        media_type=registro["tipo_archivo"],
        filename=registro["archivo"],
    )