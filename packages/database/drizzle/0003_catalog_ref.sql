-- Only decks explicitly saved against a public catalog have a reference.
-- Leave both legacy verification decks and pre-client rehearsal rows untouched.
ALTER TABLE decks ADD COLUMN catalog_ref jsonb,
  ADD CONSTRAINT deck_public_origin CHECK (
    catalog_ref IS NULL OR (
      catalog_namespace ~ '^source/[0-9a-f]{64}$'
      AND jsonb_typeof(catalog_ref) = 'object'
      AND catalog_ref @> '{"protocolVersion":2}'
      AND catalog_ref->>'format' IS NOT DISTINCT FROM format
      AND (catalog_ref->>'catalogRevision' ~ '^[1-9][0-9]*$') IS TRUE
      AND (catalog_ref->>'catalogNamespace' ~ '^rehearsal/[0-9a-f]{32}$') IS TRUE
      AND (catalog_ref->>'displayRevision' ~ '^[0-9a-f]{32}$') IS TRUE
      AND catalog_ref->>'mode' IS NOT DISTINCT FROM 'solo_mirror'
    )
  );
