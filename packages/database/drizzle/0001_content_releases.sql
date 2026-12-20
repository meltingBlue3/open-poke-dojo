-- A migration creates no signing authority. A separate database owner provisions
-- one registry and grants. Only the offline adapter may write release records.
CREATE TABLE content_registry (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  registry_id uuid NOT NULL UNIQUE,
  realm text NOT NULL CHECK (realm IN ('rehearsal', 'production'))
);
--> statement-breakpoint
CREATE TABLE content_channels (
  region text NOT NULL CHECK (region = 'CN'),
  language text NOT NULL CHECK (language = 'zh-CN'),
  format text NOT NULL CHECK (format IN ('standard','expanded')),
  mode text NOT NULL CHECK (mode IN ('ai_practice','friend_room','online_matchmaking','solo_mirror')),
  epoch integer NOT NULL DEFAULT 0 CHECK (epoch >= 0),
  decision_digest text,
  last_event text,
  PRIMARY KEY (region,language,format,mode),
  CHECK ((epoch = 0) = (last_event IS NULL) AND (epoch > 0 OR decision_digest IS NULL))
);
--> statement-breakpoint
INSERT INTO content_channels (region, language, format, mode)
SELECT 'CN','zh-CN',f,m
FROM unnest(ARRAY['standard','expanded']) f
CROSS JOIN unnest(ARRAY['ai_practice','friend_room','online_matchmaking','solo_mirror']) m;
--> statement-breakpoint
CREATE TABLE content_operators (
  key_id text PRIMARY KEY,
  principal text NOT NULL,
  public_key text UNIQUE NOT NULL
);
--> statement-breakpoint
CREATE TABLE content_grants (
  key_id text NOT NULL REFERENCES content_operators,
  capability text NOT NULL CHECK (capability IN ('register','approve','publish','revoke')),
  region text NOT NULL,
  language text NOT NULL,
  format text NOT NULL,
  mode text NOT NULL,
  PRIMARY KEY (key_id, capability, region, language, format, mode),
  FOREIGN KEY (region,language,format,mode) REFERENCES content_channels
);
--> statement-breakpoint
-- The frozen JSON documents are canonical UTF-8, stored as text without
-- parsing or reserializing. JSONB below is for non-authoritative read models.
CREATE TABLE content_candidates (
  candidate_digest text PRIMARY KEY CHECK (candidate_digest ~ '^[0-9a-f]{64}$'),
  series text NOT NULL,
  revision text NOT NULL,
  predecessor_revision text,
  predecessor_digest text,
  scope jsonb NOT NULL,
  source_batch_id text NOT NULL,
  ledger_digest text NOT NULL,
  execution_digest text NOT NULL,
  plan_digest text NOT NULL,
  descriptor text NOT NULL,
  execution text NOT NULL,
  plan text NOT NULL,
  UNIQUE (series, revision),
  UNIQUE (series, revision, candidate_digest),
  UNIQUE (candidate_digest, plan_digest),
  CHECK ((predecessor_digest IS NULL) = (predecessor_revision IS NULL)),
  CHECK (revision <> predecessor_revision),
  FOREIGN KEY (series, predecessor_revision, predecessor_digest)
    REFERENCES content_candidates (series, revision, candidate_digest)
);
--> statement-breakpoint
CREATE UNIQUE INDEX content_series_root ON content_candidates(series) WHERE predecessor_digest IS NULL;
--> statement-breakpoint
CREATE TABLE content_evidence (
  evidence_digest text PRIMARY KEY CHECK (evidence_digest ~ '^[0-9a-f]{64}$'),
  candidate_digest text NOT NULL,
  plan_digest text NOT NULL,
  evidence text NOT NULL,
  archive_digest text NOT NULL,
  UNIQUE (candidate_digest,evidence_digest),
  FOREIGN KEY (candidate_digest,plan_digest) REFERENCES content_candidates(candidate_digest,plan_digest)
);
--> statement-breakpoint
CREATE TABLE content_release_events (
  operation_id text PRIMARY KEY,
  registry_id uuid NOT NULL REFERENCES content_registry(registry_id),
  action text NOT NULL CHECK (action IN ('register','approve','reject','activate','stop','revoke')),
  request_digest text NOT NULL,
  request text NOT NULL,
  signature text NOT NULL,
  key_id text NOT NULL REFERENCES content_operators,
  principal text NOT NULL,
  reason text NOT NULL,
  recorded_at timestamptz NOT NULL,
  result jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE content_decisions (
  decision_digest text PRIMARY KEY CHECK (decision_digest ~ '^[0-9a-f]{64}$'),
  candidate_digest text NOT NULL,
  evidence_digest text NOT NULL,
  operation_id text NOT NULL UNIQUE REFERENCES content_release_events DEFERRABLE INITIALLY DEFERRED,
  predecessor_decision text REFERENCES content_decisions,
  action text NOT NULL CHECK (action IN ('approve','reject')),
  authority text NOT NULL,
  decided_at timestamptz NOT NULL,
  decision text NOT NULL,
  UNIQUE (decision_digest, candidate_digest),
  UNIQUE (decision_digest, action),
  FOREIGN KEY (candidate_digest, evidence_digest)
    REFERENCES content_evidence(candidate_digest, evidence_digest)
);
--> statement-breakpoint
CREATE INDEX content_decisions_candidate ON content_decisions(candidate_digest);
--> statement-breakpoint
CREATE TABLE content_authorizations (
  decision_digest text PRIMARY KEY,
  action text NOT NULL DEFAULT 'approve' CHECK (action = 'approve'),
  authorized boolean NOT NULL DEFAULT true,
  generation integer NOT NULL DEFAULT 1 CHECK (generation = CASE WHEN authorized THEN 1 ELSE 2 END),
  last_event text NOT NULL REFERENCES content_release_events DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (decision_digest,action) REFERENCES content_decisions(decision_digest,action)
);
--> statement-breakpoint
ALTER TABLE content_channels
  ADD FOREIGN KEY (decision_digest) REFERENCES content_authorizations,
  ADD FOREIGN KEY (last_event) REFERENCES content_release_events DEFERRABLE INITIALLY DEFERRED;
--> statement-breakpoint
CREATE TABLE content_notifications (
  operation_id text NOT NULL REFERENCES content_release_events DEFERRABLE INITIALLY DEFERRED,
  recipient text NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  attempted_at timestamptz,
  delivered_at timestamptz,
  PRIMARY KEY (operation_id, recipient)
);
--> statement-breakpoint
CREATE INDEX content_notifications_pending ON content_notifications(recipient,attempted_at ASC NULLS FIRST,operation_id)
  WHERE delivered_at IS NULL;
--> statement-breakpoint
CREATE FUNCTION opd_immutable_release() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_RELEASE: %', TG_TABLE_NAME;
END;
$$;
--> statement-breakpoint
DO $$
DECLARE tab text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['content_registry','content_operators','content_candidates',
     'content_evidence','content_decisions','content_release_events']
  LOOP
    EXECUTE format('CREATE TRIGGER keep_history BEFORE UPDATE OR DELETE OR TRUNCATE ON %I
      FOR EACH STATEMENT EXECUTE FUNCTION opd_immutable_release()', tab);
  END LOOP;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION opd_check_authorization() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT OLD.authorized OR NEW.authorized OR NEW.decision_digest <> OLD.decision_digest
     OR NEW.last_event = OLD.last_event THEN
    RAISE EXCEPTION 'IRREVERSIBLE_REVOCATION';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER revoke_only BEFORE UPDATE ON content_authorizations
  FOR EACH ROW EXECUTE FUNCTION opd_check_authorization();
--> statement-breakpoint
CREATE TRIGGER keep_authorization BEFORE DELETE OR TRUNCATE ON content_authorizations
  FOR EACH STATEMENT EXECUTE FUNCTION opd_immutable_release();
--> statement-breakpoint
CREATE FUNCTION opd_check_channel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.region, OLD.language, OLD.format, OLD.mode) <>
     (NEW.region, NEW.language, NEW.format, NEW.mode)
     OR NEW.epoch <> OLD.epoch + 1 OR NEW.last_event IS NOT DISTINCT FROM OLD.last_event THEN
    RAISE EXCEPTION 'INVALID_CHANNEL_TRANSITION';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER advance_only BEFORE UPDATE ON content_channels
  FOR EACH ROW EXECUTE FUNCTION opd_check_channel();
--> statement-breakpoint
CREATE TRIGGER keep_channel BEFORE DELETE OR TRUNCATE ON content_channels
  FOR EACH STATEMENT EXECUTE FUNCTION opd_immutable_release();
--> statement-breakpoint
-- One row per actual activation, including superseded and revoked ones. The
-- reader never needs the private report, plan, ledger, grants or outbox.
CREATE VIEW content_runtime_versions AS
SELECT r.registry_id, r.realm, e.operation_id AS activation_id, e.recorded_at AS activated_at,
       s.region, s.language, s.format, s.mode, (step->>'epoch')::integer AS epoch,
       d.decision_digest, d.evidence_digest, d.decision, d.authority,
       c.candidate_digest, c.execution_digest, c.descriptor, c.execution, c.scope,
       (s.last_event = e.operation_id AND s.epoch = (step->>'epoch')::integer
        AND s.decision_digest = d.decision_digest AND a.authorized) AS is_active
FROM content_release_events e
JOIN content_registry r USING (registry_id)
CROSS JOIN LATERAL jsonb_array_elements(e.result->'changes') change
CROSS JOIN LATERAL (SELECT change->'after' AS step) next_step
JOIN content_channels s ON s.region=step->>'region' AND s.language=step->>'language'
  AND s.format=step->>'format' AND s.mode=step->>'mode'
JOIN content_decisions d ON d.decision_digest=step->>'decisionDigest' AND d.action='approve'
JOIN content_authorizations a ON a.decision_digest=d.decision_digest
JOIN content_candidates c ON c.candidate_digest=d.candidate_digest
JOIN content_release_events p ON p.operation_id=d.operation_id AND p.action='approve'
WHERE e.action='activate' AND p.registry_id=e.registry_id
  AND e.result->>'decisionDigest'=d.decision_digest
  AND p.result->>'decisionDigest'=d.decision_digest
  AND e.result->>'candidateDigest'=c.candidate_digest AND p.result->>'candidateDigest'=c.candidate_digest;
--> statement-breakpoint
-- FOR SHARE needs update privileges in PostgreSQL. This narrow function lets
-- the future match writer hold both locks without granting it any DML.
CREATE FUNCTION opd_lock_selection(registry uuid, environment text, requested text,
  area text, lang text, rules text, kind text, revision integer, activation text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.content_registry WHERE registry_id=registry AND realm=environment) THEN
    RETURN false;
  END IF;
  PERFORM FROM public.content_authorizations
    WHERE decision_digest=requested AND authorized FOR SHARE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM FROM public.content_channels
    WHERE region=area AND language=lang AND format=rules AND mode=kind
      AND decision_digest=requested AND epoch=revision AND last_event=activation FOR SHARE;
  RETURN FOUND;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION opd_lock_selection(uuid,text,text,text,text,text,text,integer,text) FROM PUBLIC;
--> statement-breakpoint
-- Serialize permission withdrawal with the entire authorized operation. The
-- offline adapter cannot modify grants, even though it must lock them.
CREATE FUNCTION opd_lock_release_grants(actor text, required text)
RETURNS SETOF public.content_grants LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
  SELECT g.* FROM public.content_grants g
  WHERE g.key_id=actor AND g.capability=required
  ORDER BY g.region,g.language,g.format,g.mode FOR SHARE
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION opd_lock_release_grants(text,text) FROM PUBLIC;
