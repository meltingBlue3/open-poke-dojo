-- Do not infer the source of old decks from their numeric print IDs.
CREATE SEQUENCE deck_revision_seq AS integer;
--> statement-breakpoint
ALTER TABLE decks ADD COLUMN catalog_namespace text NOT NULL DEFAULT 'legacy_fixture',
  ADD COLUMN revision integer NOT NULL DEFAULT nextval('deck_revision_seq') CHECK (revision > 0);
--> statement-breakpoint
CREATE FUNCTION opd_next_deck_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.id,OLD.owner_user_id,OLD.catalog_namespace)
    IS DISTINCT FROM (NEW.id,NEW.owner_user_id,NEW.catalog_namespace) THEN
    RAISE EXCEPTION 'DECK_IDENTITY_CHANGED';
  END IF;
  NEW.revision := nextval('deck_revision_seq');
  RETURN NEW;
END;
$$;
--> statement-breakpoint
ALTER TABLE decks ALTER COLUMN revision SET DEFAULT 1;
--> statement-breakpoint
CREATE TRIGGER assign_revision BEFORE INSERT OR UPDATE ON decks
  FOR EACH ROW EXECUTE FUNCTION opd_next_deck_revision();
--> statement-breakpoint
ALTER TABLE matches ADD COLUMN binding_kind text NOT NULL DEFAULT 'legacy_fixture'
    CHECK (binding_kind IN ('legacy_fixture','approved')),
  ADD COLUMN binding_id text,
  ADD CONSTRAINT binding_identity CHECK (
    (binding_kind='legacy_fixture' AND binding_id IS NULL AND coalesce(creation_key,'') NOT LIKE 'bound.v1:%')
    OR (binding_kind='approved' AND binding_id IS NOT NULL AND binding_id=id
      AND creation_key IS NOT NULL AND creation_key LIKE 'bound.v1:%')),
  ADD UNIQUE (id,creation_key);
--> statement-breakpoint
CREATE TABLE match_start_requests (
  creation_key text PRIMARY KEY CHECK (creation_key ~ '^bound[.]v1:[0-9a-f]{64}$'),
  intent_digest text NOT NULL CHECK (intent_digest ~ '^[0-9a-f]{64}$'),
  intent jsonb NOT NULL,
  frozen jsonb,
  initial jsonb,
  status text NOT NULL CHECK (status IN ('pending','created','terminated')),
  failure text,
  match_id text UNIQUE,
  CHECK ((status='terminated') = (failure IS NOT NULL)),
  CHECK ((status='created') = (match_id IS NOT NULL)),
  CHECK (status='terminated' OR frozen IS NOT NULL),
  CHECK (match_id IS NULL OR (initial IS NOT NULL AND initial->>'matchId' IS NOT DISTINCT FROM match_id)),
  CHECK (initial IS NULL OR (frozen IS NOT NULL AND initial ? 'seed' AND jsonb_typeof(initial->'seed')='array' AND jsonb_array_length(initial->'seed')=4)),
  UNIQUE (creation_key,match_id)
);
--> statement-breakpoint
CREATE FUNCTION opd_guard_start() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'pending' OR
    (NEW.creation_key,NEW.intent_digest,NEW.intent,NEW.frozen) IS DISTINCT FROM
    (OLD.creation_key,OLD.intent_digest,OLD.intent,OLD.frozen) OR
    (OLD.initial IS NOT NULL AND NEW.initial IS DISTINCT FROM OLD.initial) OR
    (NEW.initial IS DISTINCT FROM OLD.initial AND NEW.status <> 'pending') THEN
    RAISE EXCEPTION 'IMMUTABLE_START';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER guard_start BEFORE UPDATE ON match_start_requests
  FOR EACH ROW EXECUTE FUNCTION opd_guard_start();
--> statement-breakpoint
CREATE TRIGGER keep_start BEFORE DELETE OR TRUNCATE ON match_start_requests
  FOR EACH STATEMENT EXECUTE FUNCTION opd_immutable_release();
--> statement-breakpoint
CREATE TABLE match_content_bindings (
  match_id text PRIMARY KEY,
  creation_key text NOT NULL UNIQUE,
  candidate_digest text NOT NULL,
  decision_digest text NOT NULL,
  activation_id text NOT NULL REFERENCES content_release_events(operation_id),
  epoch integer NOT NULL CHECK (epoch>0),
  admitted_at timestamptz NOT NULL,
  binding_digest text NOT NULL CHECK (binding_digest ~ '^[0-9a-f]{64}$'),
  material jsonb NOT NULL,
  FOREIGN KEY (match_id,creation_key) REFERENCES matches(id,creation_key),
  FOREIGN KEY (creation_key,match_id) REFERENCES match_start_requests(creation_key,match_id)
    DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (decision_digest,candidate_digest) REFERENCES content_decisions(decision_digest,candidate_digest),
  FOREIGN KEY (decision_digest) REFERENCES content_authorizations(decision_digest),
  UNIQUE(creation_key,match_id)
);
--> statement-breakpoint
ALTER TABLE matches ADD FOREIGN KEY (binding_id,creation_key)
  REFERENCES match_content_bindings(match_id,creation_key) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
ALTER TABLE match_start_requests ADD FOREIGN KEY (creation_key,match_id)
  REFERENCES match_content_bindings(creation_key,match_id) DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
CREATE INDEX match_binding_candidate ON match_content_bindings(candidate_digest,decision_digest);
--> statement-breakpoint
CREATE TRIGGER keep_binding BEFORE UPDATE OR DELETE OR TRUNCATE ON match_content_bindings
  FOR EACH STATEMENT EXECUTE FUNCTION opd_immutable_release();
--> statement-breakpoint
-- Take the locks for the already reserved users and deck rows. No UPDATE
-- rights on authentication, profile or deck tables are needed by the host.
CREATE FUNCTION opd_lock_start_participants(request_key text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
  spec jsonb;
  principals text[];
  rosters text[];
BEGIN
  SELECT intent INTO spec FROM public.match_start_requests
    WHERE creation_key=request_key AND status='pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  principals := ARRAY[spec->'A'->>'userId',spec->'B'->>'userId'];
  rosters := ARRAY[spec->'A'->>'deckId',spec->'B'->>'deckId'];
  PERFORM FROM public.users WHERE id=ANY(principals) ORDER BY id FOR UPDATE;
  PERFORM FROM public.decks WHERE id=ANY(rosters) ORDER BY id FOR SHARE;
  PERFORM FROM public.trainer_profiles WHERE user_id=ANY(principals) ORDER BY user_id FOR SHARE;
  RETURN true;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION opd_lock_start_participants(text) FROM PUBLIC;
