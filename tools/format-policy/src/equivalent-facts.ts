import { canonicalBytes } from "@open-poke-dojo/cards";
import type { Evidence, PrintFacts } from "./model.js";

// Remove only this row's key and its own confirmed-source row locator. Keep
// revision and every qualification field, citation, array order and date.
export function qualificationPayload({ key: _key, ...facts }: PrintFacts, printId: string) {
  const citation = (e: Evidence) =>
    e.uri.startsWith("urn:opd:confirmed-source:") &&
    e.locator === "print:" + (printId.startsWith("cn:") ? printId.slice(3) : printId)
      ? { uri: e.uri, revision: e.revision }
      : e;
  return {
    ...facts,
    evidence: facts.evidence.map(citation),
    ...(facts.release
      ? { release: { ...facts.release, evidence: citation(facts.release.evidence) } }
      : {}),
    ...(facts.practiceProduct
      ? {
          practiceProduct: {
            ...facts.practiceProduct,
            evidence: facts.practiceProduct.evidence.map(citation),
          },
        }
      : {}),
  };
}

type Row = { printId: string; gameplayId: string; facts: PrintFacts };
export function equivalentPrintFacts(rows: Row[]) {
  const first = rows[0];
  if (!first) return false;
  const bytes = canonicalBytes(qualificationPayload(first.facts, first.printId));
  return rows.every(
    (r) =>
      r.gameplayId === first.gameplayId &&
      Buffer.from(bytes).equals(canonicalBytes(qualificationPayload(r.facts, r.printId))),
  );
}
