import os
import sys
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from starlette.datastructures import Headers

SERVICE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SERVICE_DIR))

# The application normally loads the repository .env during import. Keep tests
# isolated from local credentials and configuration.
with patch("dotenv.load_dotenv"):
    import app as facial_app


class DuplicateBiometricTests(unittest.TestCase):
    def test_detects_a_face_associated_with_another_employee(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            photos_dir = Path(temporary_directory)
            (photos_dir / "registered.jpg").write_bytes(b"reference")
            records = [
                {
                    "numero_empleado": "200",
                    "nombre": "Empleado Existente",
                    "archivo": "registered.jpg",
                }
            ]

            with (
                patch.object(facial_app, "PHOTOS_DIR", photos_dir),
                patch.object(
                    facial_app,
                    "_listar_fotos_para_reconocimiento",
                    return_value=records,
                ) as list_photos,
                patch.object(
                    facial_app,
                    "_comparar_fotografia_con_referencia",
                    return_value={"verified": True, "distance": 0.1},
                ),
            ):
                duplicate = facial_app._buscar_rostro_duplicado(b"capture", "100")

        self.assertEqual(
            duplicate,
            {"numero_empleado": "200", "nombre": "Empleado Existente"},
        )
        list_photos.assert_called_once_with(incluir_inactivos=True)

    def test_selects_the_matching_employee_with_the_lowest_distance(self):
        with tempfile.TemporaryDirectory() as temporary_directory:
            photos_dir = Path(temporary_directory)
            records = [
                {
                    "numero_empleado": "200",
                    "nombre": "Coincidencia menos similar",
                    "archivo": "less-similar.jpg",
                },
                {
                    "numero_empleado": "300",
                    "nombre": "Coincidencia más similar",
                    "archivo": "most-similar.jpg",
                },
                {
                    "numero_empleado": "400",
                    "nombre": "No coincide",
                    "archivo": "not-matching.jpg",
                },
            ]
            for record in records:
                (photos_dir / record["archivo"]).write_bytes(b"reference")

            comparisons = {
                "less-similar.jpg": {"verified": True, "distance": 0.21},
                "most-similar.jpg": {"verified": True, "distance": 0.08},
                "not-matching.jpg": {"verified": False, "distance": 0.01},
            }

            with (
                patch.object(facial_app, "PHOTOS_DIR", photos_dir),
                patch.object(
                    facial_app,
                    "_listar_fotos_para_reconocimiento",
                    return_value=records,
                ),
                patch.object(
                    facial_app,
                    "_comparar_fotografia_con_referencia",
                    side_effect=lambda _content, path: comparisons[path.name],
                ) as compare_photo,
            ):
                duplicate = facial_app._buscar_rostro_duplicado(b"capture", "100")

        self.assertEqual(
            duplicate,
            {"numero_empleado": "300", "nombre": "Coincidencia más similar"},
        )
        self.assertEqual(compare_photo.call_count, 3)

    def test_allows_an_additional_reference_for_the_same_employee(self):
        records = [
            {
                "numero_empleado": "100",
                "nombre": "Empleado Actual",
                "archivo": "same-employee.jpg",
            }
        ]

        with (
            patch.object(
                facial_app,
                "_listar_fotos_para_reconocimiento",
                return_value=records,
            ),
            patch.object(
                facial_app,
                "_comparar_fotografia_con_referencia",
            ) as compare_photo,
        ):
            duplicate = facial_app._buscar_rostro_duplicado(b"capture", "100")

        self.assertIsNone(duplicate)
        compare_photo.assert_not_called()

    def test_fails_closed_when_another_employee_reference_cannot_be_checked(self):
        records = [
            {
                "numero_empleado": "200",
                "nombre": "Empleado Existente",
                "archivo": "missing.jpg",
            }
        ]

        with (
            patch.object(
                facial_app,
                "_listar_fotos_para_reconocimiento",
                return_value=records,
            ),
            self.assertRaisesRegex(
                RuntimeError,
                "No se pudo verificar una fotografía biométrica existente",
            ),
        ):
            facial_app._buscar_rostro_duplicado(b"capture", "100")


class DuplicateRegistrationRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_conflict_response_does_not_save_the_photo(self):
        image = facial_app.UploadFile(
            filename="capture.jpg",
            file=BytesIO(b"jpeg"),
            headers=Headers({"content-type": "image/jpeg"}),
        )
        duplicate = {
            "numero_empleado": "200",
            "nombre": "Empleado Existente",
        }

        with (
            patch.object(facial_app, "_validar_jpeg_de_registro", return_value=".jpg"),
            patch.object(facial_app, "_extraer_rostros", return_value=[{}]),
            patch.object(facial_app, "_generar_descriptor", return_value=[0.0]),
            patch.object(
                facial_app,
                "_buscar_rostro_duplicado",
                return_value=duplicate,
            ),
            patch.object(facial_app, "_guardar_registro") as save_photo,
        ):
            with self.assertRaises(facial_app.HTTPException) as raised:
                await facial_app.registrar_fotografia(
                    file=image,
                    nombre="Empleado Nuevo",
                    numero_empleado="100",
                    area="Operaciones",
                    sede="AIFA",
                )

        self.assertEqual(raised.exception.status_code, 409)
        self.assertIn("200 (Empleado Existente)", raised.exception.detail)
        save_photo.assert_not_called()

    async def test_validation_failure_returns_503_without_saving_the_photo(self):
        image = facial_app.UploadFile(
            filename="capture.jpg",
            file=BytesIO(b"jpeg"),
            headers=Headers({"content-type": "image/jpeg"}),
        )

        with (
            patch.object(facial_app, "_validar_jpeg_de_registro", return_value=".jpg"),
            patch.object(facial_app, "_extraer_rostros", return_value=[{}]),
            patch.object(facial_app, "_generar_descriptor", return_value=[0.0]),
            patch.object(
                facial_app,
                "_buscar_rostro_duplicado",
                side_effect=RuntimeError("comparison unavailable"),
            ),
            patch.object(facial_app, "_guardar_registro") as save_photo,
        ):
            with self.assertRaises(facial_app.HTTPException) as raised:
                await facial_app.registrar_fotografia(
                    file=image,
                    nombre="Empleado Nuevo",
                    numero_empleado="100",
                    area="Operaciones",
                    sede="AIFA",
                )

        self.assertEqual(raised.exception.status_code, 503)
        self.assertIn("No se registró la fotografía", raised.exception.detail)
        save_photo.assert_not_called()


class NameValidationTests(unittest.TestCase):
    """La regla de nombre debe coincidir con Express (backend/server/validaciones.ts)."""

    def test_accepts_the_same_names_as_express(self):
        for nombre in ("María José Núñez", "O'Connor", "Ana-Lucía Pérez", "Ma. Fernanda López", "D’Angelo"):
            self.assertEqual(facial_app._validar_nombre(f" {nombre} "), nombre)

    def test_rejects_digits_symbols_and_punctuation_only(self):
        for nombre in ("Juan 2", "Ana@Pérez", "Juan_Pérez", "...", "-"):
            with self.assertRaises(ValueError):
                facial_app._validar_nombre(nombre)


class InternalApiKeyTests(unittest.IsolatedAsyncioTestCase):
    """Solo Express (con X-Internal-Api-Key) puede usar el servicio facial."""

    CLAVE = "clave-interna-de-prueba-suficientemente-larga"

    def _request(self, path, headers=None):
        from starlette.requests import Request

        raw = [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
        return Request({"type": "http", "method": "POST", "path": path, "headers": raw, "query_string": b""})

    async def _llamar(self, path, headers=None):
        async def call_next(_request):
            return facial_app.JSONResponse({"ok": True})

        return await facial_app.exigir_api_key_interna(self._request(path, headers), call_next)

    async def test_rechaza_peticiones_sin_clave_o_con_clave_incorrecta(self):
        with patch.dict(os.environ, {"AIFA_FACIAL_API_KEY": self.CLAVE}):
            for path in ("/registros-fotograficos", "/reconocer-rostro", "/empleados", "/registros-fotograficos/x/foto"):
                self.assertEqual((await self._llamar(path)).status_code, 401, path)
                self.assertEqual(
                    (await self._llamar(path, {"X-Internal-Api-Key": "incorrecta"})).status_code, 401, path
                )

    async def test_acepta_la_clave_interna_correcta(self):
        with patch.dict(os.environ, {"AIFA_FACIAL_API_KEY": self.CLAVE}):
            response = await self._llamar("/reconocer-rostro", {"X-Internal-Api-Key": self.CLAVE})
        self.assertEqual(response.status_code, 200)

    async def test_sin_clave_configurada_el_servicio_se_niega(self):
        with patch.dict(os.environ, {"AIFA_FACIAL_API_KEY": ""}):
            response = await self._llamar("/reconocer-rostro", {"X-Internal-Api-Key": ""})
        self.assertEqual(response.status_code, 503)

    async def test_health_es_publico(self):
        with patch.dict(os.environ, {"AIFA_FACIAL_API_KEY": self.CLAVE}):
            self.assertEqual((await self._llamar("/health")).status_code, 200)

    def test_sin_cors_ni_documentacion_publica(self):
        nombres = [m.cls.__name__ for m in facial_app.app.user_middleware]
        self.assertNotIn("CORSMiddleware", nombres)
        self.assertIsNone(facial_app.app.docs_url)
        self.assertIsNone(facial_app.app.openapi_url)

    def test_comparacion_de_clave(self):
        self.assertTrue(facial_app._api_key_valida(self.CLAVE, self.CLAVE))
        self.assertFalse(facial_app._api_key_valida(self.CLAVE + "x", self.CLAVE))
        self.assertFalse(facial_app._api_key_valida(None, self.CLAVE))
        self.assertFalse(facial_app._api_key_valida("", ""))


if __name__ == "__main__":
    unittest.main()
