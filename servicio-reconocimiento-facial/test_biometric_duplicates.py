import os
import sys
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import MagicMock, patch

import numpy as np
from starlette.datastructures import Headers

SERVICE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SERVICE_DIR))

# The application normally loads the repository .env during import. Keep tests
# isolated from local credentials and configuration.
with patch("dotenv.load_dotenv"):
    import app as facial_app


DIM = 512


def _unitario(semilla: int) -> np.ndarray:
    vector = np.random.default_rng(semilla).normal(size=DIM)
    return vector / np.linalg.norm(vector)


def _a_distancia(base: np.ndarray, distancia: float, semilla: int = 99) -> np.ndarray:
    """Vector unitario a una distancia coseno exacta de `base`."""
    ruido = np.random.default_rng(semilla).normal(size=DIM)
    ortogonal = ruido - (ruido @ base) * base
    ortogonal /= np.linalg.norm(ortogonal)
    coseno = 1.0 - distancia
    return coseno * base + np.sqrt(1.0 - coseno**2) * ortogonal


def _empleado(numero: str, *vectores: np.ndarray, estado: str = "ACTIVO") -> dict:
    return {
        "numero_empleado": numero,
        "nombre": f"Empleado {numero}",
        "area": "Operaciones",
        "sede": "AIFA",
        "estado": estado,
        "vectores": np.vstack(vectores) if vectores else np.empty((0, 0)),
    }


def _rostro(x: int, y: int, w: int, h: int, confianza: float = 0.98) -> dict:
    return {
        "face": np.zeros((h, w, 3), dtype=np.float64),
        "facial_area": {"x": x, "y": y, "w": w, "h": h},
        "confidence": confianza,
    }


def _upload(contenido: bytes = b"jpeg") -> "facial_app.UploadFile":
    return facial_app.UploadFile(
        filename="capture.jpg",
        file=BytesIO(contenido),
        headers=Headers({"content-type": "image/jpeg"}),
    )


IMAGEN_640 = np.zeros((480, 640, 3), dtype=np.uint8)


class ModelConfigurationTests(unittest.TestCase):
    def test_modelo_preciso_con_umbral_estricto(self):
        self.assertIn(facial_app.MODELO_FACIAL, {"Facenet512", "ArcFace"})
        self.assertEqual(facial_app.METRICA_DISTANCIA, "cosine")
        # VGG-Face usaba 0.68: con ese umbral una pose lateral de otra persona coincidía
        self.assertLessEqual(facial_app.UMBRAL_DUPLICADO, 0.35)
        self.assertLessEqual(facial_app.UMBRAL_RECONOCIMIENTO, 0.35)
        self.assertGreater(facial_app.MARGEN_AMBIGUEDAD, 0)

    def test_umbral_configurable_rechaza_valores_fuera_de_rango(self):
        with patch.dict(os.environ, {"X_UMBRAL": "0.9"}):
            self.assertEqual(facial_app._umbral_env("X_UMBRAL", 0.3, 0.1, 0.45), 0.3)
        with patch.dict(os.environ, {"X_UMBRAL": "abc"}):
            self.assertEqual(facial_app._umbral_env("X_UMBRAL", 0.3, 0.1, 0.45), 0.3)
        with patch.dict(os.environ, {"X_UMBRAL": "0.25"}):
            self.assertEqual(facial_app._umbral_env("X_UMBRAL", 0.3, 0.1, 0.45), 0.25)


class FaceDetectionTests(unittest.TestCase):
    def test_sin_rostro_se_descarta_la_imagen_completa_de_deepface(self):
        # Con enforce_detection=False DeepFace devuelve la escena con confianza 0
        escena = _rostro(0, 0, 640, 480, confianza=0)
        with patch.object(facial_app.DeepFace, "extract_faces", return_value=[escena]):
            self.assertEqual(facial_app._detectar_rostros(IMAGEN_640), [])

    def test_descarta_detecciones_diminutas_o_de_baja_confianza(self):
        rostros = [_rostro(10, 10, 20, 20), _rostro(100, 100, 120, 140, confianza=0.5), _rostro(200, 100, 150, 180)]
        with patch.object(facial_app.DeepFace, "extract_faces", return_value=rostros) as extract:
            detectados = facial_app._detectar_rostros(IMAGEN_640)
        self.assertEqual([r["facial_area"]["x"] for r in detectados], [200])
        kwargs = extract.call_args.kwargs
        self.assertEqual(kwargs["detector_backend"], facial_app.DETECTOR_ROSTROS)
        self.assertTrue(kwargs["align"])

    def test_registro_con_cero_rostros(self):
        with patch.object(facial_app, "_detectar_rostros", return_value=[]):
            with self.assertRaises(facial_app.SinRostroError) as raised:
                facial_app._descriptor_para_registro(IMAGEN_640)
        self.assertIn("No se detectó un rostro nítido", str(raised.exception))

    def test_registro_con_varios_rostros(self):
        rostros = [_rostro(200, 100, 200, 240), _rostro(20, 20, 60, 70)]
        with (
            patch.object(facial_app, "_detectar_rostros", return_value=rostros),
            patch.object(facial_app, "_embedding_de_rostro") as embedding,
        ):
            with self.assertRaises(facial_app.MultiplesRostrosError) as raised:
                facial_app._descriptor_para_registro(IMAGEN_640)
        self.assertEqual(
            str(raised.exception),
            "Se detectó más de un rostro en la imagen. Asegúrate de que solo la persona "
            "a registrar esté frente a la cámara.",
        )
        embedding.assert_not_called()

    def test_asistencia_usa_solo_el_rostro_principal(self):
        fondo = _rostro(5, 5, 60, 70)  # persona pequeña en una esquina
        principal = _rostro(220, 120, 200, 240)
        with (
            patch.object(facial_app, "_detectar_rostros", return_value=[fondo, principal]),
            patch.object(facial_app, "_embedding_de_rostro", return_value=_unitario(1)) as embedding,
        ):
            facial_app._descriptor_para_reconocimiento(IMAGEN_640)
        embedding.assert_called_once()
        self.assertIs(embedding.call_args.args[0], principal)

    def test_rostro_principal_prefiere_el_centrado_si_el_tamano_es_similar(self):
        esquina = _rostro(0, 0, 150, 150)
        centrado = _rostro(250, 170, 140, 140)
        self.assertIs(facial_app._rostro_principal([esquina, centrado], 640, 480), centrado)
        grande = _rostro(0, 0, 300, 300)
        self.assertIs(facial_app._rostro_principal([grande, centrado], 640, 480), grande)

    def test_embedding_se_calcula_del_recorte_alineado_no_de_la_escena(self):
        modelo = MagicMock()
        modelo.input_shape = (160, 160)
        modelo.forward.return_value = list(np.arange(1, DIM + 1, dtype=float))
        recorte = _rostro(220, 120, 90, 110)
        with patch.object(facial_app, "_modelo_facial", return_value=modelo):
            vector = facial_app._embedding_de_rostro(recorte)
        lote = modelo.forward.call_args.args[0]
        self.assertEqual(lote.shape, (1, 160, 160, 3))  # el recorte, redimensionado
        self.assertAlmostEqual(float(np.linalg.norm(vector)), 1.0)

    @unittest.skipUnless(
        (facial_app.DEEPFACE_WEIGHTS_DIR / "face_detection_yunet_2023mar.onnx").is_file(),
        "pesos de YuNet no descargados",
    )
    def test_detector_real_no_encuentra_rostro_en_imagen_vacia(self):
        with self.assertRaises(facial_app.SinRostroError):
            facial_app._descriptor_para_registro(np.full((480, 640, 3), 200, dtype=np.uint8))


class DuplicateBiometricTests(unittest.TestCase):
    def setUp(self):
        # Ninguna comparación puede volver a abrir fotos con DeepFace.verify
        verify = patch.object(facial_app.DeepFace, "verify", side_effect=AssertionError("verify"))
        verify.start()
        self.addCleanup(verify.stop)

    def test_detecta_el_rostro_de_otro_empleado_con_vectores_guardados(self):
        referencia = _unitario(1)
        empleados = [_empleado("200", referencia)]
        with patch.object(facial_app, "_cargar_referencias", return_value=empleados) as cargar:
            duplicado = facial_app._buscar_rostro_duplicado(_a_distancia(referencia, 0.12), "100")
        self.assertEqual(duplicado, {"numero_empleado": "200", "nombre": "Empleado 200"})
        cargar.assert_called_once_with(incluir_inactivos=True, estricto=True)

    def test_elige_al_empleado_mas_parecido_entre_todas_sus_poses(self):
        captura = _unitario(5)
        empleados = [
            _empleado("200", _a_distancia(captura, 0.25, 1), _a_distancia(captura, 0.6, 2)),
            _empleado("300", _a_distancia(captura, 0.7, 3), _a_distancia(captura, 0.08, 4)),
            _empleado("400", _a_distancia(captura, 0.9, 5)),
        ]
        with patch.object(facial_app, "_cargar_referencias", return_value=empleados):
            duplicado = facial_app._buscar_rostro_duplicado(captura, "100")
        self.assertEqual(duplicado["numero_empleado"], "300")

    def test_pose_lateral_de_otra_persona_no_es_falso_positivo(self):
        # Caso reportado: Paso 2 (giro a la izquierda) de una persona NUEVA quedó a
        # ~0.6 del empleado 30432. Con VGG-Face (umbral 0.68) se marcaba duplicado.
        frontal_30432 = _unitario(30432)
        lateral_nueva = _a_distancia(frontal_30432, 0.60)
        with patch.object(facial_app, "_cargar_referencias", return_value=[_empleado("30432", frontal_30432)]):
            self.assertIsNone(facial_app._buscar_rostro_duplicado(lateral_nueva, "100"))
        self.assertLess(0.60, 0.68)  # el umbral anterior sí la habría bloqueado

    def test_pose_lateral_valida_del_mismo_empleado_no_se_compara_consigo(self):
        frontal = _unitario(7)
        lateral = _a_distancia(frontal, 0.33)  # máximo medido entre poses de una persona
        with patch.object(facial_app, "_cargar_referencias", return_value=[_empleado("100", frontal)]):
            self.assertIsNone(facial_app._buscar_rostro_duplicado(lateral, "100"))

    def test_falla_cerrado_si_no_se_puede_verificar_otra_referencia(self):
        with tempfile.TemporaryDirectory() as directorio:
            with patch.object(facial_app, "PHOTOS_DIR", Path(directorio)):
                with self.assertRaisesRegex(RuntimeError, "No se pudo verificar una fotografía biométrica"):
                    facial_app._completar_descriptor(
                        "200",
                        [{"id": "r1", "archivo": "no-existe.jpg", "tipo_archivo": "image/jpeg", "creado_en": "x"}],
                        estricto=True,
                    )


class StoredDescriptorTests(unittest.TestCase):
    REFS = [
        {"id": "r1", "archivo": "a.jpg", "tipo_archivo": "image/jpeg", "creado_en": "1"},
        {"id": "r2", "archivo": "b.jpg", "tipo_archivo": "image/jpeg", "creado_en": "2"},
    ]

    def _descriptor_v2(self, *ids):
        return {
            "version": facial_app.VERSION_DESCRIPTOR,
            "modelo": facial_app.MODELO_FACIAL,
            "detector": facial_app.DETECTOR_ROSTROS,
            "metrica": facial_app.METRICA_DISTANCIA,
            "vectores": [{"referencia_id": i, "vector": list(_unitario(n))} for n, i in enumerate(ids)],
        }

    def setUp(self):
        facial_app._CACHE_DESCRIPTORES.clear()
        self.addCleanup(facial_app._CACHE_DESCRIPTORES.clear)

    def test_ignora_descriptores_de_otro_modelo(self):
        self.assertEqual(facial_app._vectores_del_descriptor([0.1] * 4096), {})  # VGG-Face anterior
        otro = self._descriptor_v2("r1") | {"modelo": "VGG-Face"}
        self.assertEqual(facial_app._vectores_del_descriptor(otro), {})
        self.assertEqual(set(facial_app._vectores_del_descriptor(self._descriptor_v2("r1", "r2"))), {"r1", "r2"})

    def test_usa_los_vectores_guardados_sin_abrir_fotos_y_los_cachea(self):
        fila = {
            "numero_empleado": "200",
            "version_fila": "200|t1",
            "face_descriptor": self._descriptor_v2("r1", "r2"),
            "fotos_referencia": self.REFS,
        }
        with (
            patch.object(facial_app, "_completar_descriptor") as completar,
            patch.object(facial_app, "_embedding_de_archivo") as desde_foto,
        ):
            matriz = facial_app._matriz_de_fila(fila, estricto=True)
        self.assertEqual(matriz.shape, (2, DIM))
        completar.assert_not_called()
        desde_foto.assert_not_called()
        self.assertIn("200|t1", facial_app._CACHE_DESCRIPTORES)

    def test_descriptor_vgg_anterior_se_recalcula_una_vez(self):
        fila = {
            "numero_empleado": "200",
            "version_fila": "200|t1",
            "face_descriptor": [0.1] * 4096,
            "fotos_referencia": self.REFS,
        }
        calculadas = {
            "r1": {"referencia_id": "r1", "vector": list(_unitario(1))},
            "r2": {"referencia_id": "r2", "vector": None, "motivo": "sin_rostro"},
        }
        with patch.object(facial_app, "_completar_descriptor", return_value=calculadas) as completar:
            matriz = facial_app._matriz_de_fila(fila, estricto=False)
        completar.assert_called_once_with("200", self.REFS, False)
        self.assertEqual(matriz.shape, (1, DIM))  # la foto sin rostro usable no cuenta
        self.assertNotIn("200|t1", facial_app._CACHE_DESCRIPTORES)

    def test_guardar_agrega_el_vector_nuevo_y_conserva_los_existentes(self):
        conexion = MagicMock()
        conexion.__enter__.return_value = conexion
        empleado = {"numero_empleado": "200", "nombre": "Empleado", "area": "A", "sede": "S", "estado": "ACTIVO"}
        biometria = {"fotos_referencia": [self.REFS[0]], "face_descriptor": self._descriptor_v2("r1")}
        conexion.execute.return_value.fetchone.side_effect = [empleado, biometria]
        registro = {
            "id": "nuevo",
            "numero_empleado": "200",
            "tipo_archivo": "image/jpeg",
            "creado_en": "3",
        }
        with tempfile.TemporaryDirectory() as directorio, patch.object(facial_app, "PHOTOS_DIR", Path(directorio)):
            with patch.object(facial_app, "_connect_database", return_value=conexion):
                facial_app._guardar_registro(registro, b"jpeg", ".jpg", _unitario(9))
        insert = conexion.execute.call_args_list[-1].args[1]
        descriptor = insert[1].obj
        self.assertEqual([v["referencia_id"] for v in descriptor["vectores"]], ["r1", "nuevo"])
        self.assertEqual(descriptor["modelo"], facial_app.MODELO_FACIAL)
        self.assertEqual(len(descriptor["vectores"][1]["vector"]), DIM)


class RecognitionTests(unittest.TestCase):
    def test_reconoce_al_empleado_dentro_del_umbral(self):
        captura = _unitario(3)
        empleados = [_empleado("100", _a_distancia(captura, 0.15)), _empleado("200", _a_distancia(captura, 0.7, 5))]
        with patch.object(facial_app, "_cargar_referencias", return_value=empleados):
            resultado = facial_app._reconocer_vector(captura)
        self.assertTrue(resultado["matched"])
        self.assertEqual(resultado["numero_empleado"], "100")
        self.assertTrue(resultado["puede_registrar_asistencia"])
        self.assertAlmostEqual(resultado["distancia"], 0.15, places=6)

    def test_no_reconoce_por_encima_del_umbral(self):
        captura = _unitario(3)
        with patch.object(facial_app, "_cargar_referencias", return_value=[_empleado("100", _a_distancia(captura, 0.45))]):
            resultado = facial_app._reconocer_vector(captura)
        self.assertFalse(resultado["matched"])
        self.assertIsNone(resultado["numero_empleado"])

    def test_coincidencia_ambigua_no_marca_a_nadie(self):
        captura = _unitario(3)
        empleados = [_empleado("100", _a_distancia(captura, 0.20, 1)), _empleado("200", _a_distancia(captura, 0.23, 2))]
        with patch.object(facial_app, "_cargar_referencias", return_value=empleados):
            resultado = facial_app._reconocer_vector(captura)
        self.assertFalse(resultado["matched"])

    def test_empleado_inactivo_se_reconoce_pero_no_puede_registrar(self):
        captura = _unitario(3)
        with patch.object(
            facial_app, "_cargar_referencias", return_value=[_empleado("100", _a_distancia(captura, 0.1), estado="INACTIVO")]
        ):
            resultado = facial_app._reconocer_vector(captura)
        self.assertTrue(resultado["matched"])
        self.assertFalse(resultado["puede_registrar_asistencia"])


class RegistrationRouteTests(unittest.IsolatedAsyncioTestCase):
    async def _registrar(self):
        return await facial_app.registrar_fotografia(
            file=_upload(),
            nombre="Empleado Nuevo",
            numero_empleado="100",
            area="Operaciones",
            sede="AIFA",
        )

    def _parches_base(self):
        return (
            patch.object(facial_app, "_validar_jpeg_de_registro", return_value=".jpg"),
            patch.object(facial_app, "_decodificar_imagen", return_value=IMAGEN_640),
        )

    async def test_cero_rostros_responde_422_sin_guardar(self):
        jpeg, decode = self._parches_base()
        with (
            jpeg,
            decode,
            patch.object(facial_app, "_detectar_rostros", return_value=[]),
            patch.object(facial_app, "_buscar_rostro_duplicado") as duplicado,
            patch.object(facial_app, "_guardar_registro") as save_photo,
        ):
            with self.assertRaises(facial_app.HTTPException) as raised:
                await self._registrar()
        self.assertEqual(raised.exception.status_code, 422)
        self.assertIn("No se detectó un rostro nítido", raised.exception.detail)
        duplicado.assert_not_called()
        save_photo.assert_not_called()

    async def test_varios_rostros_responde_422_con_mensaje_claro(self):
        jpeg, decode = self._parches_base()
        with (
            jpeg,
            decode,
            patch.object(facial_app, "_detectar_rostros", return_value=[_rostro(200, 100, 200, 240), _rostro(10, 10, 80, 90)]),
            patch.object(facial_app, "_guardar_registro") as save_photo,
        ):
            with self.assertRaises(facial_app.HTTPException) as raised:
                await self._registrar()
        self.assertEqual(raised.exception.status_code, 422)
        self.assertEqual(raised.exception.detail, facial_app.MENSAJE_MULTIPLES_ROSTROS)
        save_photo.assert_not_called()

    async def test_conflict_response_does_not_save_the_photo(self):
        jpeg, decode = self._parches_base()
        vector = _unitario(1)
        with (
            jpeg,
            decode,
            patch.object(facial_app, "_descriptor_para_registro", return_value=vector),
            patch.object(
                facial_app,
                "_buscar_rostro_duplicado",
                return_value={"numero_empleado": "200", "nombre": "Empleado Existente"},
            ) as duplicado,
            patch.object(facial_app, "_guardar_registro") as save_photo,
        ):
            with self.assertRaises(facial_app.HTTPException) as raised:
                await self._registrar()
        self.assertEqual(raised.exception.status_code, 409)
        self.assertIn("200 (Empleado Existente)", raised.exception.detail)
        self.assertIs(duplicado.call_args.args[0], vector)  # se compara el vector, no la foto
        save_photo.assert_not_called()

    async def test_validation_failure_returns_503_without_saving_the_photo(self):
        jpeg, decode = self._parches_base()
        with (
            jpeg,
            decode,
            patch.object(facial_app, "_descriptor_para_registro", return_value=_unitario(1)),
            patch.object(facial_app, "_buscar_rostro_duplicado", side_effect=RuntimeError("comparison unavailable")),
            patch.object(facial_app, "_guardar_registro") as save_photo,
        ):
            with self.assertRaises(facial_app.HTTPException) as raised:
                await self._registrar()
        self.assertEqual(raised.exception.status_code, 503)
        self.assertIn("No se registró la fotografía", raised.exception.detail)
        save_photo.assert_not_called()

    async def test_registro_valido_guarda_el_vector_del_rostro(self):
        jpeg, decode = self._parches_base()
        vector = _unitario(2)
        with (
            jpeg,
            decode,
            patch.object(facial_app, "_descriptor_para_registro", return_value=vector),
            patch.object(facial_app, "_buscar_rostro_duplicado", return_value=None),
            patch.object(facial_app, "_guardar_registro", return_value={"ok": True}) as save_photo,
        ):
            await self._registrar()
        self.assertIs(save_photo.call_args.args[3], vector)


class RecognitionRouteTests(unittest.IsolatedAsyncioTestCase):
    async def test_sin_rostro_responde_422(self):
        with (
            patch.object(facial_app, "_decodificar_imagen", return_value=IMAGEN_640),
            patch.object(facial_app, "_detectar_rostros", return_value=[]),
            patch.object(facial_app, "_reconocer_vector") as reconocer,
        ):
            with self.assertRaises(facial_app.HTTPException) as raised:
                await facial_app.reconocer_rostro(file=_upload(b"\xff\xd8\xff" + b"0" * 10))
        self.assertEqual(raised.exception.status_code, 422)
        self.assertIn("No se detectó un rostro nítido", raised.exception.detail)
        reconocer.assert_not_called()

    async def test_con_personas_al_fondo_reconoce_al_rostro_principal(self):
        vector = _unitario(4)
        with (
            patch.object(facial_app, "_decodificar_imagen", return_value=IMAGEN_640),
            patch.object(facial_app, "_detectar_rostros", return_value=[_rostro(5, 5, 60, 70), _rostro(220, 120, 200, 240)]),
            patch.object(facial_app, "_embedding_de_rostro", return_value=vector),
            patch.object(facial_app, "_reconocer_vector", return_value={"matched": False}) as reconocer,
        ):
            await facial_app.reconocer_rostro(file=_upload(b"\xff\xd8\xff" + b"0" * 10))
        self.assertIs(reconocer.call_args.args[0], vector)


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
