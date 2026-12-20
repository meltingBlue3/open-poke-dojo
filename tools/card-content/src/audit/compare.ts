import { isDeepStrictEqual as equal } from "node:util";
import { canonicalBytes, type ParsedCandidate } from "@open-poke-dojo/cards";
import { checkDirectory } from "../files.js";
import { sha256 } from "../hash.js";

export function pinnedCandidate(directory: string, digest: string) {
  const parsed = checkDirectory(directory);
  if (parsed.header.candidateDigest !== digest) throw Error("CANDIDATE_PIN_MISMATCH");
  return parsed;
}

function locator({ candidate: { candidateDigest, body } }: ParsedCandidate) {
  const { packageSeries, revision, purpose } = body.identity;
  const { executionDigest, planDigest } = body.build;
  const { catalogNamespace, ledgerDigest } = body.source;
  return {
    candidateDigest,
    packageSeries,
    revision,
    purpose,
    catalogNamespace,
    ledgerDigest,
    executionDigest,
    planDigest,
  };
}

function axes({ candidate: { body }, ledger, execution, plan }: ParsedCandidate) {
  const proof = ledger.confirmation;
  return {
    identity: body.identity,
    source: body.source,
    confirmation: proof ? { receiptSha256: proof.receiptSha256, materials: proof.materials } : null,
    plan,
    scope: body.scope,
    compatibility: body.compatibility,
    rules: execution.rules,
    restrictions: execution.restrictions,
    exclusions: execution.excludedCombinations,
    dependencies: execution.dependencies,
  };
}

function changed<T extends object>(a: T, b: T) {
  const keys = Object.keys(a) as (keyof T)[];
  return Object.fromEntries(
    keys.filter((key) => !equal(a[key], b[key])).map((key) => [key, { from: a[key], to: b[key] }]),
  );
}

// The closed starter profile proves a one-to-one mapping at parse time.
// Index by source print, never by a display name or by definition order.
export function traceCatalog({ execution, ledger }: ParsedCandidate) {
  const definitions = new Map(execution.definitions.map((d) => [d.definitionId, d]));
  const restrictions = new Map(execution.restrictions.map((r) => [r.restrictionGroupId, r]));
  const dependencies = Map.groupBy(execution.dependencies, (d) => d.slotId);
  return new Map(
    ledger.records.map(({ source, entry }) => {
      const { printId, slotKey, memberId, sourceFieldPath, originalOrder, name, rawText } = source;
      const {
        gameplayId,
        definitionId,
        definitionRevision,
        slotId,
        slotRevision,
        callSiteId,
        restrictionGroupId,
        sourceRecordSha256,
        author,
        reviewRef,
        reviewSha256,
        caseIds,
      } = entry;
      const definition = definitions.get(definitionId)!;
      const { positions, rule, grants, borrowable, rewrites, origin } = definition;
      const address = {
        printId,
        slotKey,
        memberId,
        sourceFieldPath,
        originalOrder,
        gameplayId,
        definitionId,
        definitionRevision,
        slotId,
        slotRevision,
        callSiteId,
        positions,
        restrictionGroupId,
        sourceRecordSha256,
        definitionSha256: sha256(canonicalBytes(definition)),
      };
      const fields = {
        source: { slotKey, memberId, sourceFieldPath, originalOrder, sourceRecordSha256 },
        wording: {
          name,
          rawText,
          attack: source.facts.kind === "basic_attack" ? source.facts.attackName : null,
        },
        identity: { gameplayId, definitionId, definitionRevision, slotId, slotRevision },
        behavior: rule,
        positions: { callSiteId, positions },
        permissions: { origin, grants, borrowable, rewrites },
        restrictions: restrictions.get(restrictionGroupId)!,
        dependencies: dependencies.get(slotId)!,
        review: { author, reviewRef, reviewSha256, caseIds },
      };
      return [printId, { address, fields }] as const;
    }),
  );
}

export function compareCandidates(a: ParsedCandidate, b: ParsedCandidate) {
  const from = locator(a);
  const to = locator(b);
  const differences = changed(axes(a), axes(b));
  const same = from.candidateDigest === to.candidateDigest;
  const before = traceCatalog(a);
  const after = traceCatalog(b);
  const prints = [...new Set([...before.keys(), ...after.keys()])].sort((a, b) => a - b);
  const changes = [];
  for (const printId of prints) {
    const first = before.get(printId);
    const second = after.get(printId);
    if (!first || !second || from.catalogNamespace !== to.catalogNamespace) {
      if (first) changes.push({ kind: "removed", printId, from: first.address, to: null });
      if (second) changes.push({ kind: "added", printId, from: null, to: second.address });
      continue;
    }
    const fields = changed(first.fields, second.fields);
    if (Object.keys(fields).length)
      changes.push({ kind: "changed", printId, fields, from: first.address, to: second.address });
  }
  return {
    schemaVersion: "comparison.v1",
    from,
    to,
    sameExecution: from.executionDigest === to.executionDigest,
    differences,
    changes,
    history: "not_checked",
    // No proof of equivalence for other readers. Retest the entire target
    // and check the original versions used by existing matches separately.
    review: same
      ? { scope: "identical_candidate", prints: [], branches: 0, checks: [] }
      : {
          scope: "full_candidate",
          prints: [...after.keys()],
          branches: b.plan.cases.length,
          checks: [
            "source",
            "rebuild",
            "full_plan",
            "pair_admission",
            "hidden_information",
            "bound_recovery",
            "approval",
          ],
        },
  };
}
