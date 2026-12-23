import { decisionDigest, type ConfirmedSource } from "@open-poke-dojo/card-import";
type Print = ReturnType<ConfirmedSource["readPrint"]>;
type Adopted = {
  decisionId: string;
  revision: number;
  fieldPath: string;
  outcome: "applied" | "not_needed_upstream_fixed";
  value: number;
};

// readConfirmedSource already verifies the pinned materials, application ledger and lineage.
// Only interpret an operation this family understands. Keep competing or unrecognized decisions for review.
export function vettedCorrections(
  source: ConfirmedSource,
  { archive, lineage, raw }: Print,
): { accepted: Adopted[]; blocked: string[] } {
  const apps = archive.decisionApplications;
  const reject = () => ({ accepted: [], blocked: apps.map((a) => a.decisionId) });
  if (apps.length !== 1) return reject();
  const [app] = apps;
  if (
    !app ||
    app.printId !== archive.printId ||
    app.slotKey !== null ||
    app.fieldPath !== "detail.retreatCost" ||
    archive.baseFacts.printedCategory !== "pokemon" ||
    archive.decisionInputDigest !== decisionDigest(archive.printId, source.decisions)
  )
    return reject();

  const d = source.decisions.find(
    (d) => d.decisionId === app.decisionId && d.revision === app.revision,
  );
  const effective = Date.parse(source.receipt.scope.effectiveAt);
  if (
    !d ||
    d.status !== "approved" ||
    d.actionType !== "supplement_base_field" ||
    d.precondition.fieldPath !== app.fieldPath ||
    !d.scope.printIds.includes(archive.printId) ||
    !(
      Date.parse(d.scope.effectiveFrom) <= effective &&
      (d.scope.effectiveTo === null || effective < Date.parse(d.scope.effectiveTo))
    ) ||
    !d.evidence.trim() ||
    d.evidence !== app.evidence
  )
    return reject();

  const value = archive.baseFacts.retreatCost;
  const entry = lineage.corrections[0];
  if (
    value === null ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 10000 ||
    d.adoptedValue !== value ||
    lineage.adopted?.retreatCost !== value ||
    !entry ||
    entry.decisionId !== app.decisionId ||
    entry.revision !== app.revision ||
    entry.outcome !== app.outcome ||
    entry.fieldPath !== app.fieldPath
  )
    return reject();

  const detail: unknown = raw.detail_json === null ? null : JSON.parse(raw.detail_json);
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return reject();
  const rawValue = "retreatCost" in detail ? detail.retreatCost : null;
  if (app.outcome === "applied") {
    if (
      app.reason !== d.actionType ||
      app.rawValue !== rawValue ||
      app.rawValue !== d.precondition.expectedRawValue ||
      app.adoptedValue !== value ||
      entry.adoptedValue !== value
    )
      return reject();
  } else if (
    app.outcome !== "not_needed_upstream_fixed" ||
    rawValue !== value ||
    app.rawValue !== value
  )
    return reject();
  return {
    accepted: [
      {
        decisionId: app.decisionId,
        revision: app.revision,
        fieldPath: app.fieldPath,
        outcome: app.outcome,
        value,
      },
    ],
    blocked: [],
  };
}
