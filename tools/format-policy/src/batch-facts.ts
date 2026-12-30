import { sourceRowId } from "./source.js";
import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import type { ConfirmedSource } from "@open-poke-dojo/card-import";
import { packageBodySchema } from "@open-poke-dojo/cards";
import { z } from "zod";
import { citation, day, printSchema, type PrintFacts } from "./model.js";
import { fingerprint, readProductSnapshot, type ProductRow } from "./product-snapshot.js";
import { equivalentPrintFacts, qualificationPayload } from "./equivalent-facts.js";
import { factsFromRead } from "./source.js";

const text = z
  .string()
  .min(1)
  .refine((s) => s === s.trim());
const unique = (s: readonly string[]) => s.length === new Set(s).size;
export const scopeSchema = z.strictObject({
  // Only a reviewed fixed-release product cohort, not every item sharing a promo code.
  products: z.array(text).min(1).refine(unique),
  series: z
    .array(z.strictObject({ code: text, label: text, evidence: citation }))
    .refine((xs) => unique(xs.map((x) => x.code))),
  evidence: citation,
});
// Validate the full v2 print (including display fields) before projecting
// only its crosswalk. Display text cannot become policy evidence.
export const registryPrint = packageBodySchema.shape.prints.element.transform(
  ({ printId, gameplayId, setCode, collectorNumber }) => ({
    printId,
    gameplayId,
    ...(setCode === undefined ? {} : { setCode }),
    ...(collectorNumber === undefined ? {} : { collectorNumber }),
  }),
);
type Read = ReturnType<ConfirmedSource["readPrint"]>;
function completeAbilities(r: Read) {
  if (r.lineage.detached || r.archive.dataAvailability !== "ready_for_authoring") return false;
  const f = r.lineage.fields;
  const n = (path: string) => {
    const x = f[path];
    if (x?.state === "empty_array") return 0;
    return x?.state === "present" && "length" in x ? x.length : undefined;
  };
  // Both named-slot arrays must actually exist and match the adopted archive.
  // An absent field, unknown form, partial name or conflicting feature flag is not absence.
  const features = r.archive.rawSlots.filter((s) => s.kind === "F");
  const powers = r.archive.rawSlots.filter((s) => s.kind === "V");
  const flag = f["detail.featureFlag"];
  return (
    n("detail.cardFeatureItemList") === features.length &&
    n("detail.skills") === powers.length &&
    flag !== undefined &&
    "raw" in flag &&
    (features.length ? flag.raw === "1" : flag.raw === "0" || flag.raw === "2") &&
    powers.every((s) => s.powerForm === "attack" || s.powerForm === "feature") &&
    [...features, ...powers].every((s) => !!s.rawName?.trim() && s.rawName === s.rawName.trim())
  );
}

function checkSourceScope(source: ConfirmedSource) {
  if (
    source.receipt.scope.sourceSystem !== "wishlab-sqlite" ||
    source.receipt.scope.dataset !== "cards" ||
    source.receipt.scope.region !== "CN" ||
    source.receipt.scope.language !== "zh-CN"
  )
    throw Error("NOT_CN_WISHLAB_SOURCE");
}

function productJoin(index: Map<string, ProductRow[]>, code: string | null) {
  const rows = code ? index.get(code) : undefined;
  if (!rows?.length) return { status: "missing_product" } as const;
  if (rows.length !== 1) return { status: "ambiguous_product" } as const;
  if (!day.safeParse(rows[0]!.salesDate).success) return { status: "invalid_sales_date" } as const;
  return { status: "matched", product: rows[0]! } as const;
}

// All confirmed source prints; no registry, policy, evidence grants or invented
// gameplay identity. A match here is a product-table join, never admission.
export function catalogCoverage(source: ConfirmedSource, db: string) {
  checkSourceScope(source);
  const timeline = readProductSnapshot(db, source.manifest.digests.sevenColumnSha256);
  const products = Map.groupBy(timeline.rows, (r) => r.code);
  const joins = {
    matched: 0,
    missing_product: 0,
    ambiguous_product: 0,
    invalid_sales_date: 0,
    detached_identity: 0,
  };
  const abilities = { complete: 0, incomplete: 0 };
  let correctionsApplied = 0;
  for (const id of source.printIds) {
    const r = source.readPrint(id);
    joins[
      r.lineage.detached
        ? "detached_identity"
        : productJoin(products, r.archive.commodityCode).status
    ]++;
    abilities[completeAbilities(r) ? "complete" : "incomplete"]++;
    correctionsApplied += r.archive.decisionApplications.filter(
      (a) => a.outcome === "applied",
    ).length;
  }
  return {
    kind: "confirmed_source_coverage",
    confirmedBatchId: source.receipt.batchId,
    manifestSha256: source.receipt.manifestSha256,
    cardRowsSha256: source.manifest.digests.sevenColumnSha256,
    timelineSha256: timeline.sha256,
    productRows: timeline.rows.length,
    sourcePrints: source.printIds.length,
    productJoins: joins,
    practiceAbilityInventory: abilities,
    correctionsApplied,
    eligiblePrintCount: null,
    playablePrintCount: null,
  };
}

type Scope = z.infer<typeof scopeSchema>;

// Join the reviewed practice cohort without promoting incomplete catalogue facts.
function addPracticeProduct(
  f: PrintFacts,
  product: string,
  r: Read,
  byCode: Map<string, ProductRow[]>,
  cohort: Set<string>,
  labels: Map<string, Scope["series"][number]>,
  scope: Scope,
  timelineSha256: string,
  issue: (reason: string) => void,
) {
  const join = productJoin(byCode, product);
  if (join.status !== "matched") issue(join.status);
  else if (!cohort.has(product)) issue("product_outside_review");
  else if (r.archive.dataAvailability !== "ready_for_authoring") issue("restricted_archive");
  else {
    const p = join.product;
    const label = p.series === null ? undefined : labels.get(String(p.series));
    const complete = completeAbilities(r);
    if (!label) issue("unmapped_series");
    if (!complete) issue("incomplete_ability_inventory");
    if (complete && !f.abilities) f.abilities = { observed: [], complete: false };
    f.practiceProduct = {
      saleOn: p.salesDate!,
      ...(label ? { series: label.label } : {}),
      completeAbilities: complete,
      evidence: [
        {
          uri: "urn:opd:wishlab-product-timeline",
          revision: timelineSha256,
          locator: JSON.stringify(["commodity_products", p.code, p.salesDate, p.series]),
        },
        scope.evidence,
        ...(label ? [label.evidence] : []),
      ],
    };
  }
}

// An explicit review may mint a joint revision from the original manifest-level
// facts, before individual row pins are generated. Never strip a stored revision.
function revisionPins(
  rows: { printId: string; gameplayId: string; facts: PrintFacts }[],
  provenance: { receipt: string; timeline: string; scope: string },
  reviewGroups: boolean,
) {
  const groups = Map.groupBy(rows, ({ facts: f }) => JSON.stringify([f.product, f.number]));
  const equivalentGroups: string[][] = [];
  for (const group of groups.values()) {
    const rowPins = group.map(({ printId, facts }) =>
      fingerprint({ source: facts.revision, ...provenance, printId }),
    );
    if (reviewGroups && group.length > 1 && equivalentPrintFacts(group)) {
      const members = group.map((r) => r.printId);
      const revision = fingerprint({
        kind: "equivalent-print-facts-v1",
        gameplayId: group[0]!.gameplayId,
        members,
        rowPins,
        payload: qualificationPayload(group[0]!.facts, members[0]!),
      });
      for (const r of group) r.facts.revision = revision;
      equivalentGroups.push(members);
    } else {
      group.forEach((r, i) => {
        r.facts.revision = rowPins[i]!;
      });
    }
  }
  return equivalentGroups;
}

export function buildBatchFacts(
  source: ConfirmedSource,
  db: string,
  registry: unknown,
  scopeInput: unknown,
  reviewGroups = false,
) {
  checkSourceScope(source);
  const scope = scopeSchema.parse(scopeInput);
  scope.products.sort();
  scope.series.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
  const selected = registryPrint
    .array()
    .min(1)
    .parse(registry)
    .sort((a, b) => comparePrintId(a.printId, b.printId));
  if (new Set(selected.map((x) => x.printId)).size !== selected.length)
    throw Error("DUPLICATE_REGISTERED_PRINT");
  const scopeSha256 = fingerprint(scope);
  const timeline = readProductSnapshot(db, source.manifest.digests.sevenColumnSha256);
  const byCode = Map.groupBy(timeline.rows, (r) => r.code);
  const cohort = new Set(scope.products);
  const labels = new Map(scope.series.map((s) => [s.code, s]));
  const known = new Set(source.printIds.map((id) => "cn:" + id));
  const diagnostics: { printId: string; reason: string }[] = [];
  const corrections = [];
  const facts: { printId: string; gameplayId: string; facts: PrintFacts }[] = [];
  for (const registered of selected) {
    const { printId, gameplayId } = registered;
    const issue = (reason: string) => diagnostics.push({ printId, reason });
    if (!known.has(printId)) {
      issue("missing_confirmed_print");
      continue;
    }
    const r = source.readPrint(sourceRowId(printId));
    for (const { decisionId, revision, outcome, fieldPath } of r.archive.decisionApplications)
      corrections.push({ printId, decisionId, revision, outcome, fieldPath });
    const f = factsFromRead(source, r);
    if (r.lineage.detached) {
      issue("detached_identity");
      continue;
    }
    if (!registered.setCode || !registered.collectorNumber || !f.product || !f.number) {
      issue("incomplete_print_identity");
      continue;
    }
    if (registered.setCode !== f.product || registered.collectorNumber !== f.number)
      throw Error("REGISTRY_SOURCE_MISMATCH: " + printId);
    addPracticeProduct(f, f.product, r, byCode, cohort, labels, scope, timeline.sha256, issue);
    facts.push({ printId, gameplayId, facts: printSchema.parse(f) });
  }
  const equivalentGroups = revisionPins(
    facts,
    { receipt: source.receiptSha256, timeline: timeline.sha256, scope: scopeSha256 },
    reviewGroups,
  );
  const factsSha256 = fingerprint(facts.map((r) => [r.printId, fingerprint(r)]));
  const receipt = {
    version: 1,
    use: "practice_product_facts",
    confirmedBatchId: source.receipt.batchId,
    manifestSha256: source.receipt.manifestSha256,
    receiptSha256: source.receiptSha256,
    cardRowsSha256: source.manifest.digests.sevenColumnSha256,
    productRows: timeline.rows.length,
    timelineSha256: timeline.sha256,
    reviewedProducts: scope.products.map((code) => ({ code, rows: byCode.get(code) ?? [] })),
    reviewedScope: scope,
    registrySha256: fingerprint(selected),
    correctionSha256: fingerprint(corrections),
    diagnosticsSha256: fingerprint(diagnostics),
    factsSha256,
    ...(reviewGroups ? { equivalentGroups } : {}),
    registered: selected.length,
    generated: facts.length,
    practiceProductJoined: facts.filter((r) => r.facts.practiceProduct).length,
  };
  return { facts, receipt, reviewSha256: fingerprint(receipt), diagnostics, corrections };
}
