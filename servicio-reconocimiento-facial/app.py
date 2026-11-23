"""
Servicio de reconocimiento facial para el sistema AIFA.
"""

import asyncio
import logging
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from deepface import DeepFace

app = FastAPI(
    title="AIFA - Reconocimiento Facial",
    description="Detección facial y almacenamiento local de fotografías para pruebas.",
    version="1.1.0",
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
    os.getenv("AIFA_FACIAL_DATA_DIR", str(Path(__file__).resolve().parent / "data"))
).resolve()
PHOTOS_DIR = DATA_DIR / "fotos"
DATABASE_PATH = DATA_DIR / "registros_fotograficos.sqlite3"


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


def _inicializar_almacenamiento() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    PHOTOS_DIR.mkdir(parents=True, exist_ok=True)

    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS registros_fotograficos (
                id TEXT PRIMARY KEY,
                nombre TEXT NOT NULL,
                numero_empleado TEXT NOT NULL,
                area TEXT NOT NULL,
                sede TEXT NOT NULL,
                estado TEXT NOT NULL CHECK (estado IN ('ACTIVO', 'INACTIVO')),
                archivo TEXT NOT NULL,
                tipo_archivo TEXT NOT NULL,
                rostros_detectados INTEGER NOT NULL,
                creado_en TEXT NOT NULL
            )
            """
        )
        connection.execute(
            """
            CREATE INDEX IF NOT EXISTS idx_registros_numero_empleado
            ON registros_fotograficos(numero_empleado, creado_en)
            """
        )


def _extraer_rostros(contenido: bytes) -> list:
    return DeepFace.extract_faces(
        img_path=BytesIO(contenido),
        detector_backend="opencv",
        enforce_detection=True,
        align=True,
    )


def _guardar_registro(registro: dict, contenido: bytes, extension: str) -> dict:
    archivo = f"{registro['id']}{extension}"
    ruta_foto = PHOTOS_DIR / archivo
    ruta_temporal = PHOTOS_DIR / f".{archivo}.tmp"

    try:
        ruta_temporal.write_bytes(contenido)
        ruta_temporal.replace(ruta_foto)

        with sqlite3.connect(DATABASE_PATH) as connection:
            connection.execute(
                """
                INSERT INTO registros_fotograficos (
                    id, nombre, numero_empleado, area, sede, estado,
                    archivo, tipo_archivo, rostros_detectados, creado_en
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    registro["id"],
                    registro["nombre"],
                    registro["numero_empleado"],
                    registro["area"],
                    registro["sede"],
                    registro["estado"],
                    archivo,
                    registro["tipo_archivo"],
                    registro["rostros_detectados"],
                    registro["creado_en"],
                ),
            )
    except Exception:
        if ruta_temporal.exists():
            ruta_temporal.unlink()
        if ruta_foto.exists():
            ruta_foto.unlink()
        raise

    return {**registro, "archivo": archivo}


def _obtener_registro(registro_id: str) -> dict | None:
    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.row_factory = sqlite3.Row
        row = connection.execute(
            "SELECT * FROM registros_fotograficos WHERE id = ?",
            (registro_id,),
        ).fetchone()

    return dict(row) if row else None


def _listar_registros(limit: int, offset: int) -> list[dict]:
    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            """
            SELECT * FROM registros_fotograficos
            ORDER BY creado_en DESC, id DESC
            LIMIT ? OFFSET ?
            """,
            (limit, offset),
        ).fetchall()

    return [dict(row) for row in rows]


def _listar_empleados() -> list[dict]:
    with sqlite3.connect(DATABASE_PATH) as connection:
        connection.row_factory = sqlite3.Row
        rows = connection.execute(
            """
            SELECT
                registro.numero_empleado,
                registro.nombre,
                registro.area,
                registro.sede,
                registro.estado,
                registro.creado_en AS ultima_foto_en,
                (
                    SELECT COUNT(*)
                    FROM registros_fotograficos AS fotos
                    WHERE fotos.numero_empleado = registro.numero_empleado
                ) AS total_fotos
            FROM registros_fotograficos AS registro
            WHERE registro.id = (
                SELECT ultimo.id
                FROM registros_fotograficos AS ultimo
                WHERE ultimo.numero_empleado = registro.numero_empleado
                ORDER BY ultimo.creado_en DESC, ultimo.id DESC
                LIMIT 1
            )
            ORDER BY registro.nombre COLLATE NOCASE, registro.numero_empleado
            """
        ).fetchall()

    return [dict(row) for row in rows]


_inicializar_almacenamiento()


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
        )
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

    ruta_foto = PHOTOS_DIR / registro["archivo"]
    if not ruta_foto.is_file():
        raise HTTPException(status_code=404, detail="El archivo de la fotografía no existe.")

    return FileResponse(
        ruta_foto,
        media_type=registro["tipo_archivo"],
        filename=registro["archivo"],
    )