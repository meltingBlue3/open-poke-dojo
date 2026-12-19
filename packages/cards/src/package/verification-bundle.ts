import type {
  MatchState,
  GameplayCardId,
  CardDefinitionId,
  MatchContentBundle,
  MatchRuleset,
} from "@open-poke-dojo/engine";
import {
  parseCandidate,
  immutable,
  sameBytes,
  type ParsedCandidate,
  type CandidateFiles,
} from "./candidate.js";
import { canonicalBytes, type Sha256 } from "./codec.js";

/** Restricted adapter for offline fixture tests. No registration or approval. */
export function materializeVerificationBundle(files: CandidateFiles, sha256: Sha256) {
  const { header, execution } = parseCandidate(files, sha256);
  if (header.purpose !== "validation_only")
    throw Error("Verification adapter only accepts fixtures");
  const content: MatchContentBundle = {
    version: header.candidateDigest,
    prints: {},
    definitions: Object.create(null),
  };
  const index = new Map(execution.definitions.map((d) => [d.definitionId, d]));
  for (const p of execution.prints) {
    const d = index.get(p.definitionId)!;
    const gameplayId = p.gameplayId as GameplayCardId;
    content.prints[p.printId] = {
      printId: p.printId,
      gameplayId,
      formats: [execution.scope.format],
    };
    content.definitions[gameplayId] = {
      ...d.rule,
      gameplayId,
      definitionId: d.definitionId as CardDefinitionId,
      name: p.name,
    };
  }
  const rules: MatchRuleset = execution.rules;
  return immutable({ content, rules });
}

// Diagnostic address only. The engine still validates the complete snapshot,
// replay and permissions against an independently supplied configuration.
export function locateNativeStep(candidate: ParsedCandidate, state: MatchState) {
  const frame = state.stack.at(-1);
  const sourceId = frame?.sourceCards[0];
  const card = sourceId && state.instances[sourceId];
  if (
    !frame ||
    frame.sourceCards.length !== 1 ||
    !card ||
    card.id !== sourceId ||
    card.owner !== frame.controller ||
    candidate.header.candidateDigest !== state.manifest.cardSetVersion ||
    candidate.header.candidateDigest !== state.config.content.version
  )
    throw Error("Native source or candidate mismatch");
  const held = state.players[card.owner].hand.includes(card.id);
  const staged = state.staging.some(
    (row) =>
      row.card === card.id &&
      row.frameId === frame.frameId &&
      row.purpose === "in_use_trainer" &&
      row.owner === card.owner,
  );
  if (held === staged || frame.costCommitted !== staged || (frame.stepIndex === 0) !== held)
    throw Error("Native source location mismatch");
  const { printId } = card;
  const record = candidate.ledger.records.find((r) => r.source.printId === printId);
  const d = candidate.execution.definitions.find(
    (d) => d.definitionId === record?.entry.definitionId,
  );
  const position = d?.positions.find((p) => p.nodeIndex === frame.stepIndex);
  if (
    !record ||
    !d ||
    !position ||
    state.config.content.prints[printId]?.gameplayId !== d.gameplayId ||
    state.config.content.definitions[d.gameplayId]?.definitionId !== d.definitionId ||
    frame.parentFrameId !== null ||
    d.rule.category !== "trainer" ||
    !sameBytes(canonicalBytes(frame.nodes), canonicalBytes(d.rule.effect))
  )
    throw Error("Native step mismatch");
  const { definitionId, definitionRevision, slotId, slotRevision, callSiteId } = d;
  const { slotKey, memberId, sourceFieldPath, originalOrder } = record.source;
  return {
    candidateDigest: candidate.header.candidateDigest,
    definitionId,
    definitionRevision,
    slotId,
    slotRevision,
    callSiteId,
    ...position,
    printId,
    slotKey,
    memberId,
    sourceFieldPath,
    originalOrder,
  };
}
