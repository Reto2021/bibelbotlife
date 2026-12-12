-- pgvector operators live in the extensions schema; these functions only had public on their search_path.
ALTER FUNCTION public.search_golden_answers(extensions.vector, double precision, integer, text) SET search_path = public, extensions;
ALTER FUNCTION public.search_theology(extensions.vector, double precision, integer, public.theology_source_type) SET search_path = public, extensions;
