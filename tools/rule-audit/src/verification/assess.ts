import { parseCandidate, digestContent, type CandidateFiles } from "@open-poke-dojo/cards";
import {
  assessPair,
  publicPairDecision,
  type DeckSubmission,
  type AdmissionContext,
} from "@open-poke-dojo/rules";
import { recheckEvidence, type EvidenceFiles, type EvidencePin } from "./verify.js";
import { catalog, sha, type ConfirmedSource } from "./profile.js";

export interface PairInput {
  context: AdmissionContext;
  A: DeckSubmission;
  B: DeckSubmission;
}

/** Offline diagnostics only. An eligible result confers no authority to open a match. */
export function assessVerifiedPair(
  files: CandidateFiles,
  archive: EvidenceFiles,
  pin: EvidencePin,
  request: PairInput,
  source?: ConfirmedSource,
) {
  const result = recheckEvidence(files, archive, pin, source);
  if (!result.allPassed) throw Error("Independent evidence did not pass");
  const candidate = parseCandidate(files, sha);
  const assessment = assessPair(catalog(candidate), request.context, request);
  const decision = publicPairDecision(assessment);
  const base = {
    schemaVersion: "pair-assessment.v1",
    authorization: "not_checked",
    candidateDigest: result.candidateDigest,
    evidenceDigest: result.evidenceDigest,
    purpose: candidate.header.purpose,
    request,
    assessment,
  };
  if (!assessment.eligible) return { decision, privateReport: base };
  const { content, rules } = assessment.bundle;
  const positions = candidate.execution.definitions
    .filter((d) => Object.hasOwn(content.definitions, d.gameplayId))
    .map(({ definitionId, definitionRevision, slotId, slotRevision, callSiteId, positions }) => ({
      definitionId,
      definitionRevision,
      slotId,
      slotRevision,
      callSiteId,
      positions,
    }));
  const bundleDigest = digestContent("bundle", { content, rules, positions }, sha);
  return { decision, privateReport: { ...base, positions, bundleDigest } };
}
