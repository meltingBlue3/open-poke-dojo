import { decisionDigest, type ConfirmedSource } from "@open-poke-dojo/card-import";
type Print = ReturnType<ConfirmedSource["readPrint"]>;
type Adopted = {
  decisionId: string;
  revision: number;
  fieldPath: string;
  outcome: "applied" | "not_needed_upstream_fixed";
  value: number;
};

type Application = Print["archive"]["decisionApplications"][number];
type Decision = ConfirmedSource["decisions"][number];

function validApplication(
  app: Application | undefined,
  archive: Print["archive"],
  source: ConfirmedSource,
): app is Application {
  return (
    !!app &&
    app.printId === archive.printId &&
    app.slotKey === null &&
    app.fieldPath === "detail.retreatCost" &&
    archive.baseFacts.printedCategory === "pokemon" &&
    archive.decisionInputDigest === decisionDigest(archive.printId, source.decisions)
  );
}

function validDecision(
  d: Decision | undefined,
  app: Application,
  sourceRowId: Print["archive"]["printId"],
  effective: number,
): d is Decision {
  return (
    !!d &&
    d.status === "approved" &&
    d.actionType === "supplement_base_field" &&
    d.precondition.fieldPath === app.fieldPath &&
    d.scope.printIds.includes(sourceRowId) &&
    Date.parse(d.scope.effectiveFrom) <= effective &&
    (d.scope.effectiveTo === null || effective < Date.parse(d.scope.effectiveTo)) &&
    !!d.evidence.trim() &&
    d.evidence === app.evidence
  );
}

function validAdoption(
  value: number | null,
  d: Decision,
  app: Application,
  lineage: Print["lineage"],
): value is number {
  const entry = lineage.corrections[0];
  return (
    value !== null &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 10000 &&
    d.adoptedValue === value &&
    lineage.adopted?.retreatCost === value &&
    !!entry &&
    entry.decisionId === app.decisionId &&
    entry.revision === app.revision &&
    entry.outcome === app.outcome &&
    entry.fieldPath === app.fieldPath
  );
}

function validRawOutcome(
  detail: unknown,
  app: Application,
  d: Decision,
  value: number,
  entry: Print["lineage"]["corrections"][number],
): app is Application & { outcome: Adopted["outcome"] } {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return false;
  const rawValue = "retreatCost" in detail ? detail.retreatCost : null;
  if (app.outcome === "applied")
    return (
      app.reason === d.actionType &&
      app.rawValue === rawValue &&
      app.rawValue === d.precondition.expectedRawValue &&
      app.adoptedValue === value &&
      entry.adoptedValue === value
    );
  return (
    app.outcome === "not_needed_upstream_fixed" && rawValue === value && app.rawValue === value
  );
}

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
  if (!validApplication(app, archive, source)) return reject();

  const d = source.decisions.find(
    (d) => d.decisionId === app.decisionId && d.revision === app.revision,
  );
  const effective = Date.parse(source.receipt.scope.effectiveAt);
  if (!validDecision(d, app, archive.printId, effective)) return reject();

  const value = archive.baseFacts.retreatCost;
  if (!validAdoption(value, d, app, lineage)) return reject();
  const detail: unknown = raw.detail_json === null ? null : JSON.parse(raw.detail_json);
  if (!validRawOutcome(detail, app, d, value, lineage.corrections[0]!)) return reject();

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
