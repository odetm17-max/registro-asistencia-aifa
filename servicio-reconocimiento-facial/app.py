"""
Servicio de reconocimiento facial para el sistema AIFA.
"""

import asyncio
import hmac
import logging
import math
import os
import re
import unicodedata
import uuid
from contextlib import closing
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any, Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import numpy as np

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from dotenv import load_dotenv
from pydantic import BaseModel
from deepface import DeepFace
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")

# ------------------------------------------------------------
# Seguridad: servicio INTERNO. Solo Express le habla, con la clave compartida
# AIFA_FACIAL_API_KEY en la cabecera X-Internal-Api-Key. No hay CORS (el
# navegador nunca llama a este servicio) y /docs queda oculto salvo que se
# habilite explícitamente con AIFA_FACIAL_DOCS=1 (útil solo en desarrollo).
# ------------------------------------------------------------
API_KEY_HEADER = "X-Internal-Api-Key"
RUTAS_PUBLICAS = frozenset({"/health"})
DOCS_HABILITADOS = os.getenv("AIFA_FACIAL_DOCS", "").strip() == "1"


def _api_key_configurada() -> str:
    return os.getenv("AIFA_FACIAL_API_KEY", "").strip()


def _api_key_valida(recibida: str | None, configurada: str) -> bool:
    """Comparación en tiempo constante; sin clave configurada nada es válido."""
    if not configurada or not recibida:
        return False
    return hmac.compare_digest(recibida.encode("utf-8"), configurada.encode("utf-8"))


app = FastAPI(
    title="AIFA - Reconocimiento Facial (servicio interno)",
    description="Detección facial con referencias biométricas centralizadas en PostgreSQL.",
    version="1.3.0",
    docs_url="/docs" if DOCS_HABILITADOS else None,
    redoc_url=None,
    openapi_url="/openapi.json" if DOCS_HABILITADOS else None,
)


@app.middleware("http")
async def exigir_api_key_interna(request: Request, call_next):
    if request.url.path in RUTAS_PUBLICAS:
        return await call_next(request)
    if DOCS_HABILITADOS and request.url.path in {"/docs", "/openapi.json", "/docs/oauth2-redirect"}:
        return await call_next(request)
    configurada = _api_key_configurada()
    if not configurada:
        return JSONResponse(
            status_code=503,
            content={"detail": "Servicio facial sin configurar: falta AIFA_FACIAL_API_KEY."},
        )
    if not _api_key_valida(request.headers.get(API_KEY_HEADER), configurada):
        return JSONResponse(status_code=401, content={"detail": "No autorizado."})
    return await call_next(request)


MAX_IMAGE_SIZE = 5 * 1024 * 1024
MAX_RECORD_IMAGE_SIZE = 2 * 1024 * 1024
MAX_IMAGE_DIMENSION = 8000  # evita bombas de descompresión

# Longitudes tomadas del esquema real del proyecto (VARCHAR):
# empleados.numero_empleado VARCHAR(50), nombre_completo VARCHAR(200),
# cat_areas.nombre / cat_sedes.nombre VARCHAR(150).
MAX_NUMERO_EMPLEADO_LEN = 50
MAX_NOMBRE_LEN = 200
MAX_CATALOGO_LEN = 150
NUMERO_EMPLEADO_RE = re.compile(r"^\d{1,50}$")

ALLOWED_TYPES = {
    "image/jpeg",
    "image/png",
    "image/webp"
}
# El registro biométrico acepta únicamente JPEG real (RN-03.2 y contrato del frontend).
RECORD_IMAGE_TYPES = {
    "image/jpeg": (b"\xff\xd8\xff", ".jpg"),
}
IMAGE_SIGNATURES = {
    "image/jpeg": lambda contenido: contenido.startswith(b"\xff\xd8\xff"),
    "image/png": lambda contenido: contenido.startswith(b"\x89PNG\r\n\x1a\n"),
    "image/webp": lambda contenido: (
        len(contenido) >= 12
        and contenido[:4] == b"RIFF"
        and contenido[8:12] == b"WEBP"
    ),
}

DATA_DIR = Path(
    os.getenv("AIFA_FACIAL_DATA_DIR", str(PROJECT_ROOT / "data" / "biometria"))
).resolve()
PHOTOS_DIR = DATA_DIR / "fotos"
# DeepFace guarda sus pesos en <DEEPFACE_HOME>/.deepface/weights, con
# DEEPFACE_HOME = carpeta personal por defecto (misma regla que
# deepface.commons.folder_utils). En Docker DEEPFACE_HOME=/opt/deepface y los
# pesos se descargan al construir la imagen.
DEEPFACE_HOME = Path(os.getenv("DEEPFACE_HOME") or str(Path.home())).resolve()
DEEPFACE_WEIGHTS = DEEPFACE_HOME / ".deepface" / "weights" / "vgg_face_weights.onnx"


class RegistroFotografico(BaseModel):
    id: str
    registro_id: str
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
    # Informativo para el orquestador; el backend principal sigue siendo responsable
    # de validar y registrar los eventos de asistencia (RN-02).
    puede_registrar_asistencia: bool | None = None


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


def _estado_bd() -> dict:
    """Comprobación de solo lectura del esquema que necesita el servicio."""
    try:
        with closing(psycopg.connect(_database_url(), connect_timeout=2)) as connection:
            connection.execute("SET TRANSACTION READ ONLY")
            tablas = connection.execute(
                """
                SELECT
                    to_regclass('public.empleados') IS NOT NULL,
                    to_regclass('public.cat_areas') IS NOT NULL,
                    to_regclass('public.cat_sedes') IS NOT NULL,
                    to_regclass('public.biometria_empleado') IS NOT NULL
                """
            ).fetchone()
        return {
            "conectada": True,
            "tablas_requeridas_presentes": all(tablas),
            "detalle": {
                "empleados": tablas[0],
                "cat_areas": tablas[1],
                "cat_sedes": tablas[2],
                "biometria_empleado": tablas[3],
            },
        }
    except Exception as error:
        logging.warning("No se pudo verificar PostgreSQL: %s", type(error).__name__)
        return {"conectada": False, "tablas_requeridas_presentes": False}


def _error_db(accion: str, error: Exception) -> HTTPException:
    """Traduce errores de PostgreSQL sin ocultar el error real."""
    logging.exception("Error de PostgreSQL durante %s", accion)
    sqlstate = getattr(error, "sqlstate", None)
    if isinstance(error, psycopg.OperationalError):
        return HTTPException(
            status_code=503,
            detail=(
                f"No se pudo completar {accion}: PostgreSQL no está disponible "
                "o rechazó las credenciales. Verifica DATABASE_URL."
            ),
        )
    if isinstance(error, psycopg.Error):
        sufijo = f" (SQLSTATE {sqlstate})" if sqlstate else ""
        return HTTPException(
            status_code=500,
            detail=(
                f"Error de PostgreSQL durante {accion}: "
                f"{type(error).__name__}{sufijo}. "
                "Revisa que el esquema de la base de datos esté aplicado."
            ),
        )
    return HTTPException(
        status_code=500,
        detail=(
            f"Error inesperado durante {accion}: {type(error).__name__}: "
            f"{str(error)[:300]}."
        ),
    )


def _texto_obligatorio(valor: object, campo: str, longitud_maxima: int) -> str:
    if not isinstance(valor, str):
        raise ValueError(f"{campo} debe recibirse exclusivamente como texto.")
    limpio = valor.strip()
    if not limpio:
        raise ValueError(f"{campo} no puede estar vacío.")
    if any(ord(caracter) < 32 or ord(caracter) == 127 for caracter in valor):
        raise ValueError(f"{campo} contiene caracteres de control no permitidos.")
    if len(limpio) > longitud_maxima:
        raise ValueError(
            f"{campo} supera la longitud máxima de {longitud_maxima} caracteres."
        )
    return limpio


def _validar_numero_empleado(valor: object) -> str:
    limpio = _texto_obligatorio(
        valor, "numero_empleado", MAX_NUMERO_EMPLEADO_LEN
    )
    if not NUMERO_EMPLEADO_RE.fullmatch(limpio):
        raise ValueError(
            "numero_empleado debe contener únicamente dígitos del 0 al 9 "
            "(se conservan los ceros iniciales)."
        )
    return limpio


def _validar_nombre(valor: object) -> str:
    limpio = _texto_obligatorio(valor, "nombre", MAX_NOMBRE_LEN)
    # Misma regla que Express (backend/server/validaciones.ts): letras,
    # espacios, puntos (p. ej. "Ma. José"), guiones y apóstrofes.
    permitidos = ".-'’"
    for caracter in limpio:
        es_letra = unicodedata.category(caracter).startswith("L")
        if not (es_letra or caracter.isspace() or caracter in permitidos):
            raise ValueError(
                "nombre solo puede contener letras, espacios, puntos, guiones y apóstrofes."
            )
    if not any(unicodedata.category(c).startswith("L") for c in limpio):
        raise ValueError("nombre debe contener al menos una letra.")
    return limpio


def _validar_catalogo(valor: object, campo: str) -> str:
    limpio = _texto_obligatorio(valor, campo, MAX_CATALOGO_LEN)
    puntuacion = "-.,()/&#"
    for caracter in limpio:
        categoria = unicodedata.category(caracter)
        es_letra_o_numero = categoria.startswith("L") or categoria.startswith("N")
        if not (es_letra_o_numero or caracter.isspace() or caracter in puntuacion):
            raise ValueError(
                f"{campo} contiene caracteres no permitidos en nombres de catálogo."
            )
    return limpio


def _validar_imagen_decodificable(contenido: bytes) -> None:
    try:
        import cv2

        imagen = cv2.imdecode(
            np.frombuffer(contenido, dtype="uint8"),
            cv2.IMREAD_COLOR,
        )
    except Exception as error:
        raise ValueError("No se pudo procesar la imagen.") from error
    if imagen is None:
        raise ValueError("El contenido del archivo no es una imagen decodificable.")
    alto, ancho = imagen.shape[:2]
    if alto < 1 or ancho < 1 or alto > MAX_IMAGE_DIMENSION or ancho > MAX_IMAGE_DIMENSION:
        raise ValueError("Las dimensiones de la imagen no son válidas.")


def _validar_jpeg_de_registro(contenido: bytes, tipo_archivo: str) -> str:
    configuracion = RECORD_IMAGE_TYPES.get(tipo_archivo)
    if configuracion is None:
        raise ValueError("Formato no permitido. Utiliza JPEG.")
    firma, extension = configuracion
    if not contenido.startswith(firma):
        raise ValueError("El contenido del archivo no coincide con un JPEG real.")
    if not contenido.rstrip(b"\x00").endswith(b"\xff\xd9"):
        raise ValueError("El archivo JPEG está incompleto o corrupto.")
    _validar_imagen_decodificable(contenido)
    return extension


def _referencias_validas(valor: object) -> list[dict]:
    """Acepta solo referencias con la forma que usa el servicio.

    Las filas creadas por implementaciones anteriores pueden contener rutas
    (strings) en lugar de objetos. Se omiten con aviso en vez de provocar un 500.
    """
    if not isinstance(valor, list):
        if valor not in (None,):
            logging.warning("Se omitió fotos_referencia con forma inesperada.")
        return []
    referencias: list[dict] = []
    campos = ("id", "archivo", "tipo_archivo", "creado_en")
    for indice, referencia in enumerate(valor):
        if not isinstance(referencia, dict) or any(
            not isinstance(referencia.get(campo), str) for campo in campos
        ):
            logging.warning(
                "Se omitió referencia fotográfica %d por formato incompatible.", indice
            )
            continue
        referencias.append(referencia)
    return referencias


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


def _extraer_rostros(contenido: bytes, enforce_detection: bool = True) -> list:
    return DeepFace.extract_faces(
        img_path=BytesIO(contenido),
        detector_backend="opencv",
        enforce_detection=enforce_detection,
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

        with closing(_connect_database()) as connection, connection:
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
            referencias = _referencias_validas(
                biometria["fotos_referencia"] if biometria else None
            )
            referencias.append(referencia)
            connection.execute(
                """
                INSERT INTO biometria_empleado (
                    numero_empleado, face_descriptor, fotos_referencia, activa
                ) VALUES (%s, %s, %s, TRUE)
                ON CONFLICT (numero_empleado) DO UPDATE SET
                    face_descriptor = EXCLUDED.face_descriptor,
                    fotos_referencia = EXCLUDED.fotos_referencia,
                    activa = biometria_empleado.activa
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
        "registro_id": registro["id"],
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
            referencia.value->>'id' AS registro_id,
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
            CASE
                WHEN jsonb_typeof(biometria.fotos_referencia) = 'array'
                THEN biometria.fotos_referencia
                ELSE '[]'::jsonb
            END
        ) AS referencia(value)
    """
    parameters: list[object] = []
    condiciones = ["jsonb_typeof(referencia.value) = 'object'"]
    if registro_id is not None:
        condiciones.append("referencia.value->>'id' = %s")
        parameters.append(registro_id)
    query += " WHERE " + " AND ".join(condiciones)
    query += " ORDER BY referencia.value->>'creado_en' DESC, referencia.value->>'id' DESC"
    if limit is not None:
        query += " LIMIT %s OFFSET %s"
        parameters.extend((limit, offset))

    with closing(_connect_database()) as connection, connection:
        row = connection.execute(
            query,
            parameters,
        ).fetchall()
    return [dict(item) for item in row]


def _listar_registros(limit: int, offset: int) -> list[dict]:
    return _consultar_registros(limit=limit, offset=offset)


def _listar_empleados() -> list[dict]:
    with closing(_connect_database()) as connection, connection:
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
            referencias = _referencias_validas(empleado["fotos_referencia"])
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


def _listar_fotos_para_reconocimiento(
    incluir_inactivos: bool = False,
) -> list[dict]:
    with closing(_connect_database()) as connection, connection:
        query = """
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
        """
        if not incluir_inactivos:
            query += " WHERE biometria.activa = TRUE"
        query += " ORDER BY empleado.numero_empleado"
        rows = connection.execute(query).fetchall()
        registros = []
        for empleado in rows:
            referencias = _referencias_validas(empleado["fotos_referencia"])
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


def _comparar_fotografia_con_referencia(
    contenido: bytes,
    ruta_foto: Path,
) -> dict:
    return DeepFace.verify(
        img1_path=BytesIO(contenido),
        img2_path=str(ruta_foto),
        model_name="VGG-Face",
        detector_backend="opencv",
        distance_metric="cosine",
        align=True,
    )


def _buscar_rostro_duplicado(
    contenido: bytes,
    numero_empleado: str,
) -> dict | None:
    mejor_coincidencia: dict | None = None
    menor_distancia = float("inf")

    for registro in _listar_fotos_para_reconocimiento(incluir_inactivos=True):
        if registro["numero_empleado"] == numero_empleado:
            continue

        archivo = registro.get("archivo")
        if (
            not isinstance(archivo, str)
            or not archivo
            or Path(archivo).name != archivo
        ):
            raise RuntimeError(
                "No se pudo verificar una fotografía biométrica existente."
            )

        ruta_foto = PHOTOS_DIR / archivo
        if not ruta_foto.is_file():
            raise RuntimeError(
                "No se pudo verificar una fotografía biométrica existente."
            )

        try:
            comparacion = _comparar_fotografia_con_referencia(contenido, ruta_foto)
        except Exception as error:
            logging.exception(
                "Error al comprobar duplicidad con la referencia facial %s",
                archivo,
            )
            raise RuntimeError(
                "No se pudo completar la validación de rostros duplicados."
            ) from error

        if comparacion["verified"]:
            try:
                distancia = float(comparacion["distance"])
            except (KeyError, TypeError, ValueError, OverflowError) as error:
                raise RuntimeError(
                    "No se pudo determinar la similitud de una referencia facial."
                ) from error
            if not math.isfinite(distancia) or distancia < 0:
                raise RuntimeError(
                    "No se pudo determinar la similitud de una referencia facial."
                )
            if distancia < menor_distancia:
                menor_distancia = distancia
                mejor_coincidencia = {
                    "numero_empleado": registro["numero_empleado"],
                    "nombre": registro["nombre"],
                }

    return mejor_coincidencia


def _reconocer_fotografia(contenido: bytes) -> dict:
    mejor_resultado: dict | None = None
    ultimo_error: Exception | None = None

    for registro in _listar_fotos_para_reconocimiento():
        archivo = registro["archivo"]
        if Path(archivo).name != archivo:
            logging.warning("Se omitió una ruta de foto inválida: %s", archivo)
            continue

        ruta_foto = PHOTOS_DIR / archivo
        if not ruta_foto.is_file():
            logging.warning("No existe la foto registrada: %s", archivo)
            continue

        # Una foto de referencia corrupta no debe invalidar a las demás, pero
        # si todas fallan se propaga el error para no simular un "no reconocido".
        try:
            comparacion = _comparar_fotografia_con_referencia(contenido, ruta_foto)
        except Exception as error:
            ultimo_error = error
            logging.exception(
                "Error al comparar con la foto de referencia %s", archivo
            )
            continue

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
        if ultimo_error is not None:
            raise ultimo_error
        return {
            "matched": False,
            "numero_empleado": None,
            "nombre": None,
            "area": None,
            "sede": None,
            "estado": None,
            "distancia": None,
            "umbral": None,
            "puede_registrar_asistencia": False,
        }

    estado = str(mejor_resultado.get("estado") or "").strip().upper()
    puede_registrar = bool(mejor_resultado["matched"]) and estado == "ACTIVO"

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
            "puede_registrar_asistencia": False,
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
    } | {"puede_registrar_asistencia": puede_registrar}


PHOTOS_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/health")
def health(request: Request):
    """Liveness público mínimo; el detalle solo con la clave interna."""
    base_datos = _estado_bd()
    pesos_presentes = DEEPFACE_WEIGHTS.is_file()
    listo = pesos_presentes and base_datos["conectada"] and base_datos["tablas_requeridas_presentes"]
    if not _api_key_valida(request.headers.get(API_KEY_HEADER), _api_key_configurada()):
        return {"ok": True, "listo_para_reconocimiento": listo}
    return {
        "ok": True,
        "servicio": "reconocimiento-facial",
        "version": "1.2.0",
        "deepface": {
            "importado": True,
            "modelo": "VGG-Face",
            "pesos": {
                "archivo": DEEPFACE_WEIGHTS.name,
                "presentes": pesos_presentes,
            },
        },
        "base_de_datos": base_datos,
        "listo_para_reconocimiento": (
            pesos_presentes
            and base_datos["conectada"]
            and base_datos["tablas_requeridas_presentes"]
        ),
    }


@app.post("/detectar-rostro")
async def detectar_rostro(file: UploadFile = File(...)):
    """Detecta rostros en una fotografía (0 rostros es un resultado válido)."""

    tipo_archivo = file.content_type or ""
    validar_firma = IMAGE_SIGNATURES.get(tipo_archivo)
    if validar_firma is None:
        await file.close()
        raise HTTPException(
            status_code=415,
            detail="Formato no permitido. Utiliza JPG, PNG o WEBP.",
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
        _validar_imagen_decodificable(contenido)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    try:
        # enforce_detection=False evita excepciones cuando no hay rostro;
        # los falsos positivos de DeepFace tienen confianza 0 y se descartan.
        extraidos = await asyncio.to_thread(
            _extraer_rostros, contenido, False
        )
        rostros = [
            rostro for rostro in extraidos
            if float(rostro.get("confidence", 0)) > 0
        ]
    except Exception as error:
        logging.exception("Error durante la detección facial")
        raise HTTPException(
            status_code=422,
            detail="No se pudo analizar la imagen para detectar rostros.",
        ) from error

    resultados = []
    for rostro in rostros:
        area = rostro["facial_area"]
        resultados.append(
            {
                "confianza": float(rostro["confidence"]),
                "ubicacion": {
                    "x": int(area["x"]),
                    "y": int(area["y"]),
                    "ancho": int(area["w"]),
                    "alto": int(area["h"]),
                },
            }
        )

    return {
        "ok": True,
        "rostros_detectados": len(resultados),
        "rostros": resultados,
    }


@app.post(
    "/reconocer-rostro",
    response_model=ResultadoReconocimiento,
    tags=["Reconocimiento facial"],
    summary="Comparar una fotografía contra los registros faciales",
)
async def reconocer_rostro(file: UploadFile = File(...)):
    tipo_archivo = file.content_type or ""
    validar_firma = IMAGE_SIGNATURES.get(tipo_archivo)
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
        _validar_imagen_decodificable(contenido)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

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
    except Exception as error:
        # Incluye psycopg.errors.UndefinedTable: antes caía en un 500 genérico
        # que ocultaba la causa real (esquema ausente).
        raise _error_db("comparar el rostro con los registros", error) from error


@app.post(
    "/registros-fotograficos",
    response_model=RegistroFotografico,
    status_code=201,
    tags=["Registros fotográficos"],
    summary="Guardar una foto JPEG con datos consultados desde PostgreSQL",
)
async def registrar_fotografia(
    file: UploadFile = File(..., description="Foto JPEG real, máximo 2 MB."),
    nombre: Any = Form(..., description="Nombre completo del empleado (texto)."),
    numero_empleado: Any = Form(..., description="Número de empleado (solo dígitos como texto)."),
    area: Any = Form(..., description="Área del empleado (texto)."),
    sede: Any = Form(..., description="Sede del empleado (texto)."),
):
    # Todo campo de texto se valida aquí: sin conversiones silenciosas de tipo.
    # El estado que pudiera enviar el frontend se ignora y se toma de PostgreSQL.
    try:
        numero_limpio = _validar_numero_empleado(numero_empleado)
        nombre_limpio = _validar_nombre(nombre)
        area_limpia = _validar_catalogo(area, "area")
        sede_limpia = _validar_catalogo(sede, "sede")
    except ValueError as error:
        await file.close()
        raise HTTPException(status_code=422, detail=str(error)) from error

    tipo_archivo = file.content_type or ""
    if tipo_archivo not in RECORD_IMAGE_TYPES:
        await file.close()
        raise HTTPException(
            status_code=415,
            detail="Formato no permitido. Utiliza JPEG.",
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

    try:
        extension = _validar_jpeg_de_registro(contenido, tipo_archivo)
    except ValueError as error:
        raise HTTPException(
            status_code=415,
            detail=f"Fotografía JPEG inválida: {error}",
        ) from error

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

    try:
        rostro_duplicado = await asyncio.to_thread(
            _buscar_rostro_duplicado,
            contenido,
            numero_limpio,
        )
    except Exception as error:
        logging.exception("No se pudo validar la duplicidad de la fotografía facial")
        raise HTTPException(
            status_code=503,
            detail=(
                "No se pudo comprobar si el rostro ya está asociado a otro empleado. "
                "No se registró la fotografía; intente nuevamente."
            ),
        ) from error

    if rostro_duplicado:
        raise HTTPException(
            status_code=409,
            detail=(
                "El rostro ya está asociado al empleado "
                f"{rostro_duplicado['numero_empleado']} "
                f"({rostro_duplicado['nombre']}). Verifique el número de empleado "
                "antes de registrar esta fotografía."
            ),
        )

    registro = {
        "id": str(uuid.uuid4()),
        "numero_empleado": numero_limpio,
        "nombre": nombre_limpio,
        "area": area_limpia,
        "sede": sede_limpia,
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
    except Exception as error:
        raise _error_db("guardar el registro fotográfico", error) from error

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
    try:
        return await asyncio.to_thread(_listar_registros, limit, offset)
    except Exception as error:
        raise _error_db("listar los registros fotográficos", error) from error


@app.get(
    "/empleados",
    response_model=list[EmpleadoRegistrado],
    tags=["Empleados"],
    summary="Listar empleados con fotografías registradas",
)
async def listar_empleados():
    try:
        return await asyncio.to_thread(_listar_empleados)
    except Exception as error:
        raise _error_db("listar los empleados", error) from error


@app.get(
    "/registros-fotograficos/{registro_id}",
    response_model=RegistroFotografico,
    tags=["Registros fotográficos"],
    summary="Consultar un registro por su ID",
)
async def consultar_registro_fotografico(registro_id: str):
    try:
        registro = await asyncio.to_thread(_obtener_registro, registro_id)
    except Exception as error:
        raise _error_db("consultar el registro fotográfico", error) from error
    if not registro:
        raise HTTPException(status_code=404, detail="Registro fotográfico no encontrado.")
    return registro


@app.get(
    "/registros-fotograficos/{registro_id}/foto",
    tags=["Registros fotográficos"],
    summary="Descargar la foto asociada al registro",
)
async def obtener_fotografia(registro_id: str):
    try:
        registro = await asyncio.to_thread(_obtener_registro, registro_id)
    except Exception as error:
        raise _error_db("obtener la fotografía", error) from error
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