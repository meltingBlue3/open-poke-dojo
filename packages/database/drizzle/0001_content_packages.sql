-- Opening inputs are written once, separately from the evolving match state.
ALTER TABLE matches
  ADD COLUMN content_version text NOT NULL,
  ADD COLUMN content_digest text NOT NULL CHECK (content_digest ~ '^[0-9a-f]{64}$'),
  ADD COLUMN opening_snapshot jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE decks
  ADD COLUMN catalog_namespace text NOT NULL DEFAULT 'verification',
  ADD COLUMN content_version text NOT NULL DEFAULT 'verification',
  ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK (revision > 0);
