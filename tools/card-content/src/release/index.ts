import { isDeepStrictEqual as equal } from "node:util";
import { canonicalBytes, parseRelease } from "@open-poke-dojo/cards";
import { sha256 } from "../hash.js";
import { affectedDecisions, releaseRepository, type DojoDatabase } from "@open-poke-dojo/database";
import { authenticateRequest } from "./request.js";
import { recoverArchive, revalidate, sealArchive, type ReleasePaths } from "./archive.js";

export async function stageRelease(
  options: ReleasePaths & { database: DojoDatabase },
  signed: Uint8Array,
) {
  const { database, ...paths } = options;
  const { realm } = paths;
  const request = await authenticateRequest(database, realm, signed);
  const repo = releaseRepository(database);
  const receipt = await repo.receipt(request);
  if (receipt) return receipt;
  const { command } = request;
  if (command.action === "register") {
    const material = sealArchive(paths, command);
    return repo.importRelease(request, material);
  }
  if ("scope" in command) {
    const { candidateDigest, evidenceDigest, scope, action, predecessorDecision } = command;
    const material = await repo.material(candidateDigest, evidenceDigest);
    if (!material) throw Error("NOT_REGISTERED");
    if (!equal(material.scope, scope)) throw Error("SCOPE_MISMATCH");
    const saved = recoverArchive(paths, command);
    if (!equal(saved.material, material)) throw Error("MATERIAL_MISMATCH");
    revalidate(saved);
    return repo.decide(request, material, (authority, decidedAt) => {
      const bytes = canonicalBytes({
        schemaVersion: "decision.v1",
        candidateDigest,
        evidenceDigest,
        action,
        authority,
        decidedAt,
        reason: request.reason,
        predecessorDecision,
        approvedScope: action === "approve" ? scope : null,
      });
      const { decisionDigest } = parseRelease(saved.files, saved.archive.evidence, bytes, sha256);
      return { decisionDigest, decision: Buffer.from(bytes).toString("utf8") };
    });
  }
  if (command.action !== "activate") return repo.switchRelease(request, []);
  const ids = affectedDecisions(command);
  const prepared = [];
  for (const id of ids) {
    const approved = await repo.decision(id);
    if (approved?.action !== "approve") throw Error("NO_APPROVAL");
    if (!approved.authorized) throw Error("APPROVAL_REVOKED");
    const saved = recoverArchive(paths, approved);
    const result = parseRelease(
      saved.files,
      saved.archive.evidence,
      Buffer.from(approved.decision),
      sha256,
    );
    if (
      result.decisionDigest !== id ||
      result.decision.authority !== approved.authority ||
      result.decision.action !== "approve" ||
      !approved.authority.startsWith(realm + "/" + request.registryId + "/")
    )
      throw Error("DECISION_MISMATCH");
    prepared.push({ material: saved.material, decisionDigest: id, decision: approved.decision });
  }
  return repo.switchRelease(request, prepared);
}
