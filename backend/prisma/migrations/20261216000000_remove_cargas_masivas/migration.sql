-- Elimina los objetos obsoletos de cargas masivas sin modificar migraciones históricas.

DO $$
BEGIN
  IF to_regclass('public.cargas_masivas') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.cargas_masivas) THEN
      RAISE EXCEPTION
        'No se puede eliminar cargas_masivas: la tabla contiene registros.';
    END IF;
  END IF;
END
$$;

DROP TABLE IF EXISTS public.cargas_masivas;

DROP TYPE IF EXISTS public.estado_carga;
