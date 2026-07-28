-- Normalization helper for weighted catalog search (codex §19):
-- lowercases and strips non-alphanumerics so BPC157 / BPC-157 / "BPC 157"
-- compare equal.
CREATE OR REPLACE FUNCTION catalog_norm(text) RETURNS text AS $$
  SELECT regexp_replace(lower(coalesce($1, '')), '[^a-z0-9]+', '', 'g')
$$ LANGUAGE SQL IMMUTABLE;
