"""
Reindexa y calibra los descriptores faciales (biometria_empleado.face_descriptor).

Uso:
    python reindexar_embeddings.py                 # calcula y GUARDA los vectores que falten
    python reindexar_embeddings.py --solo-calibrar # solo mide distancias, NO escribe

En Docker:
    docker compose exec facial python reindexar_embeddings.py

Al cambiar de modelo (VGG-Face → Facenet512) los vectores anteriores dejan de
servir. El servicio los recalcula bajo demanda, pero conviene correr este script
tras desplegar para que la primera petición no tenga que hacerlo.

La calibración compara todas las referencias entre sí:
  - misma persona: distancia máxima entre poses (frontal / laterales)
  - personas distintas: distancia mínima entre empleados
Un buen umbral queda por encima de la primera y claramente por debajo de la segunda.
"""

import argparse
import itertools
import sys
from contextlib import closing

import numpy as np

import app as servicio


def _vectores_desde_fotos(referencias: list[dict]) -> list[np.ndarray]:
    vectores = []
    for referencia in referencias:
        archivo = referencia["archivo"]
        ruta = servicio.PHOTOS_DIR / archivo
        if servicio.Path(archivo).name != archivo or not ruta.is_file():
            print(f"  ! sin archivo: {archivo}")
            continue
        vector = servicio._embedding_de_archivo(ruta)
        if vector is None:
            print(f"  ! sin rostro usable: {archivo}")
            continue
        vectores.append(vector)
    return vectores


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--solo-calibrar", action="store_true", help="no escribe en PostgreSQL")
    args = parser.parse_args()

    print(
        f"Modelo {servicio.MODELO_FACIAL} + detector {servicio.DETECTOR_ROSTROS} "
        f"({servicio.METRICA_DISTANCIA}); umbral reconocimiento {servicio.UMBRAL_RECONOCIMIENTO:.2f}, "
        f"duplicado {servicio.UMBRAL_DUPLICADO:.2f}, margen {servicio.MARGEN_AMBIGUEDAD:.2f}"
    )

    if args.solo_calibrar:
        with closing(servicio._connect_database()) as connection, connection:
            connection.execute("SET TRANSACTION READ ONLY")
            filas = connection.execute(
                "SELECT numero_empleado, fotos_referencia FROM biometria_empleado ORDER BY numero_empleado"
            ).fetchall()
        por_empleado = {}
        for fila in filas:
            referencias = servicio._referencias_validas(fila["fotos_referencia"])
            print(f"- {fila['numero_empleado']}: {len(referencias)} foto(s)")
            por_empleado[fila["numero_empleado"]] = _vectores_desde_fotos(referencias)
    else:
        empleados = servicio._cargar_referencias(incluir_inactivos=True, estricto=False)
        por_empleado = {}
        for empleado in empleados:
            matriz = empleado["vectores"]
            por_empleado[empleado["numero_empleado"]] = list(matriz) if matriz.size else []
            print(f"- {empleado['numero_empleado']}: {len(por_empleado[empleado['numero_empleado']])} vector(es) guardado(s)")

    def distancia(a: np.ndarray, b: np.ndarray) -> float:
        return float(1.0 - a @ b)

    misma = [
        distancia(a, b)
        for vectores in por_empleado.values()
        for a, b in itertools.combinations(vectores, 2)
    ]
    distinta = [
        distancia(a, b)
        for (_, va), (_, vb) in itertools.combinations(por_empleado.items(), 2)
        for a in va
        for b in vb
    ]
    print()
    if misma:
        print(f"Misma persona     : máx {max(misma):.3f}  mediana {np.median(misma):.3f}  ({len(misma)} pares)")
    if distinta:
        print(f"Personas distintas: mín {min(distinta):.3f}  mediana {np.median(distinta):.3f}  ({len(distinta)} pares)")
    if distinta and min(distinta) <= servicio.UMBRAL_DUPLICADO:
        print("AVISO: hay personas distintas por debajo del umbral de duplicado; revise esas fotos.")
    if misma and max(misma) > servicio.UMBRAL_RECONOCIMIENTO:
        print(
            "Nota: algunas poses de la misma persona superan el umbral; el reconocimiento usa "
            "la referencia MÁS parecida (normalmente la frontal), así que no impide el marcaje."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
