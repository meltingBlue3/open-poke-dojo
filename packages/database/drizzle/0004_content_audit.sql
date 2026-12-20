-- No automatic grant. Only an explicitly provisioned rehearsal reviewer may
-- enumerate impact. Even that role cannot select a request or a state snapshot.
CREATE VIEW content_audit_releases WITH (security_barrier=true) AS
SELECT r.registry_id, c.candidate_digest, c.descriptor, c.execution_digest,
       c.source_batch_id, c.ledger_digest, c.plan_digest, c.series, c.revision, c.predecessor_digest,
       e.evidence_digest, e.archive_digest, d.decision_digest, d.action, a.authorized,
       s.last_event AS active_event, s.epoch AS active_epoch
FROM content_registry r CROSS JOIN content_candidates c
JOIN content_evidence e USING (candidate_digest)
LEFT JOIN content_decisions d USING (candidate_digest, evidence_digest)
LEFT JOIN content_authorizations a ON a.decision_digest=d.decision_digest
LEFT JOIN content_channels s ON s.decision_digest=d.decision_digest
   AND s.format='standard' AND s.mode='solo_mirror'
WHERE r.realm='rehearsal' AND c.scope->>'format'='standard'
  AND c.scope->'modes'='["solo_mirror"]'::jsonb;
--> statement-breakpoint
CREATE INDEX match_pending_candidate ON match_start_requests
  ((frozen->'pin'->>'candidateDigest')) WHERE status='pending';
--> statement-breakpoint
CREATE VIEW content_audit_reservations WITH (security_barrier=true) AS
SELECT r.registry_id, f->>'candidateDigest' AS candidate_digest,
       f->>'decisionDigest' AS decision_digest, f->>'activationId' AS activation_id,
       (f->>'epoch')::integer AS epoch,
       encode(sha256(convert_to(q.creation_key,'UTF8')),'hex') AS reservation_ref
FROM content_registry r CROSS JOIN match_start_requests q
CROSS JOIN LATERAL (SELECT q.frozen->'pin' AS f) pinned
WHERE r.realm='rehearsal' AND q.status='pending' AND f->>'realm'=r.realm
  AND f->>'registryId'=r.registry_id::text AND f->>'mode'='solo_mirror'
  AND f->>'format'='standard';
--> statement-breakpoint
-- Project references, never material, private positions, seats or prompt contents.
-- A mismatch remains visible to the retention check and blocks a positive trace.
-- Select by immutable candidate scope. The match row is evidence to check.
CREATE VIEW content_audit_matches WITH (security_barrier=true) AS
SELECT r.registry_id, b.match_id, b.candidate_digest, b.decision_digest,
       b.activation_id, b.epoch, b.binding_digest, c.execution_digest,
       instant AS admitted_at, checked_status AS status,
       m.state_snapshot->'next'->>'type'='decision' AS awaiting_choice,
       EXISTS (SELECT FROM match_results t WHERE t.match_id=m.id) AS result_stored,
       (m.binding_kind='approved' AND m.mode='solo_mirror' AND m.format='standard'
        AND checked_status IS NOT NULL
        AND q.status='created' AND q.match_id=m.id AND q.intent->>'realm'=r.realm
        AND q.intent->>'registryId'=r.registry_id::text
        AND q.intent->>'format'=m.format AND q.intent->>'mode'=m.mode
        AND q.frozen->'pin'=b.material->'pin'
        AND b.material->'pin'=jsonb_build_object(
          'registryId',r.registry_id,'realm',r.realm,'region','CN','language','zh-CN',
          'format',m.format,'mode',m.mode,'activationId',b.activation_id,'epoch',b.epoch,
          'decisionDigest',b.decision_digest,'candidateDigest',b.candidate_digest,
          'executionDigest',c.execution_digest)
        AND b.material->>'schemaVersion'='binding.v1' AND b.material->>'matchId'=m.id
        AND b.material->>'creationKey'=q.creation_key AND b.material->>'intentDigest'=q.intent_digest
        AND b.material->>'admittedAt'=instant
        AND b.material->'scope'=c.scope
        AND m.version_manifest->>'rulesetVersion'=c.scope->>'rulesetVersion'
        AND m.version_manifest->>'engineVersion'=b.material->'compatibility'->>'engineVersion'
        AND m.version_manifest->>'stateSchemaVersion'=b.material->'compatibility'->>'stateSchemaVersion'
        AND m.version_manifest->>'rngVersion'=b.material->'compatibility'->>'rngVersion'
        AND m.version_manifest->>'protocolVersion'=b.material->'compatibility'->>'protocolVersion'
        AND m.version_manifest->>'cardSetVersion'=b.candidate_digest
        AND m.state_snapshot->'manifest'=m.version_manifest) IS TRUE AS links_valid
FROM content_registry r CROSS JOIN match_content_bindings b
JOIN content_candidates c ON c.candidate_digest=b.candidate_digest
JOIN matches m ON m.id=b.match_id
JOIN match_start_requests q ON q.creation_key=b.creation_key
CROSS JOIN LATERAL (
  SELECT to_char(b.admitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS instant,
         CASE WHEN m.status IN ('active','paused_unresolved','ended') THEN m.status END AS checked_status
) admission
WHERE r.realm='rehearsal' AND c.scope->>'format'='standard'
  AND c.scope->'modes'='["solo_mirror"]'::jsonb;
--> statement-breakpoint
-- The starter profile has a single print per trainer use and a unique attack
-- slot. Never infer actual usage from the private roster or resolution stack.
CREATE VIEW content_audit_uses WITH (security_barrier=true) AS
SELECT m.registry_id, e.match_id, e.turn, e.event->>'type' AS kind,
       row_number() OVER (PARTITION BY e.match_id ORDER BY e.id) AS ordinal,
       CASE WHEN e.event->>'type'='trainerUsed' AND jsonb_typeof(e.event->'prints')='array'
            THEN CASE WHEN jsonb_array_length(e.event->'prints')=1
                           AND jsonb_typeof(e.event->'prints'->0)='number'
                      THEN e.event->'prints'->0 END END AS print_id,
       CASE WHEN e.event->>'type'='attack' AND jsonb_typeof(e.event->'attack')='string'
            THEN e.event->>'attack' END AS attack
FROM match_presentation_events e JOIN content_audit_matches m ON m.match_id=e.match_id
WHERE m.links_valid AND e.audience='public' AND e.event->>'type' IN ('trainerUsed','attack');
