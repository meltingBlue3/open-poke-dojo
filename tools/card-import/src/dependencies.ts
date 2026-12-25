import type { Matrix09Member, NormalizedPrintArchive, ReverseDependencyEdge } from "./types.js";

type SlotMembers = Readonly<Record<string, Matrix09Member>>;

// A two-hop join avoids expanding every potential reader against every card.
// Fact edges point at a domain, predicate edges give its concrete reading slots.
// Text matches identify candidates only, never authoritative gameplay exclusions.
const predicates = [
  ["retreat_cost", /撤退|撤离/],
  ["hp", /HP|体力|生命值/i],
  ["attribute", /属性|弱点|抵抗力|能量/],
  ["trainer_subtype", /训练家|物品|道具|支援者|竞技场/],
  ["card_name", /卡名|名字|名称|进化|「/],
  ["rule_signal", /奖赏|规则|VSTAR|VMAX|GX|宝可梦ex|昏厥/],
  ["granted_power", /招式|特性|力量/],
] as const;

function factWriter(edges: ReverseDependencyEdge[], sourcePrintId: number) {
  return (
    factKind: ReverseDependencyEdge["factKind"],
    factKey: string,
    readerKind = "candidate_domain",
    readerRef: string = factKind,
  ) => {
    edges.push({ factKind, factKey, sourcePrintId, readerKind, readerRef });
  };
}
type FactWriter = ReturnType<typeof factWriter>;

function appendArchiveFacts(a: NormalizedPrintArchive, fact: FactWriter) {
  const sourcePrintId = a.printId;
  fact("card_name", a.rawName, "same_name_group", "name:" + a.rawName);
  if (a.trainer) fact("trainer_subtype", a.trainer.adoptedSubtype);
  if (a.baseFacts.printedCategory === "pokemon") {
    fact("retreat_cost", String(a.baseFacts.retreatCost ?? "missing"));
    fact("hp", String(a.baseFacts.hp ?? "missing"));
    fact("attribute", String(a.baseFacts.attributeCode ?? "missing"));
  }
  for (const signal of a.ruleSignals) fact("rule_signal", signal.id);
  for (const grant of a.grantedPowers) {
    fact(
      "granted_power",
      grant.powerKind,
      "host_quota_copy_and_combination_candidates",
      grant.sourceSlotKey + ":" + grant.powerKind,
    );
    if (grant.sharedLimit)
      fact("granted_power", grant.sourceSlotKey, "shared_limit", grant.sharedLimit);
  }
  for (const app of a.decisionApplications) {
    fact(
      "decision",
      app.decisionId + "@" + app.revision,
      app.outcome,
      (app.slotKey ?? sourcePrintId) + ":" + app.fieldPath,
    );
  }
}

function appendPredicateReaders(
  edges: ReverseDependencyEdge[],
  sourcePrintId: number,
  key: string,
  ref: string,
  text: string,
) {
  for (const [domain, pattern] of predicates) {
    if (!pattern.test(text)) continue;
    edges.push({
      factKind: "predicate",
      factKey: domain,
      sourcePrintId,
      readerKind: "candidate_reader",
      readerRef: ref,
      readerPrintId: sourcePrintId,
      readerSlotKey: key,
      condition: text,
    });
  }
}

function appendSharedLimit(slot: NormalizedPrintArchive["rawSlots"][number], fact: FactWriter) {
  const key = slot.slotKey;
  if (slot.kind === "V") fact("raw_slot", key, "shared_limit", "vstar");
  if ((slot.kind === "E" || slot.kind === "D") && slot.rawName?.endsWith("GX"))
    fact("raw_slot", key, "shared_limit", "gx");
}

function appendSlotFacts(
  a: NormalizedPrintArchive,
  edges: ReverseDependencyEdge[],
  fact: FactWriter,
  slotMembers?: SlotMembers,
) {
  const sourcePrintId = a.printId;
  for (const slot of a.rawSlots) {
    const key = slot.slotKey;
    appendSharedLimit(slot, fact);
    const m = slotMembers?.[key];
    const ref = m?.memberId ?? key;
    fact("raw_slot", key, m?.memberId ? "exact_member" : "unmapped_review", ref);
    if (m?.memberId && m.parentId)
      fact("multi_text_parent", m.memberId, "exact_variant_parent", m.parentId);
    if (m?.memberId) for (const target of m.refs) fact("raw_slot", key, "matrix_candidate", target);
    const text = (slot.kind === "T" ? a.trainer?.proprietaryText : slot.rawText) ?? "";
    appendPredicateReaders(edges, sourcePrintId, key, ref, text);
  }
}

export function buildReverseDependencies(
  archives: readonly NormalizedPrintArchive[],
  slotMembers?: SlotMembers,
): ReverseDependencyEdge[] {
  const edges: ReverseDependencyEdge[] = [];
  for (const a of archives) {
    if (a.findings.some((f) => f.fieldPath === "identity" && f.severity === "blocking_print"))
      continue;
    const fact = factWriter(edges, a.printId);
    appendArchiveFacts(a, fact);
    appendSlotFacts(a, edges, fact, slotMembers);
  }
  return edges;
}

/** Resolve a candidate domain lazily, preserving the source value and the exact
 * reader. This also returns negative and aggregate predicates for review. */
export function readersOfFact(
  edges: readonly ReverseDependencyEdge[],
  sourcePrintId: number,
  factKind: ReverseDependencyEdge["factKind"],
): ReverseDependencyEdge[] {
  const sources = edges.filter((e) => e.sourcePrintId === sourcePrintId && e.factKind === factKind);
  if (!sources.length) return [];
  const readers = edges.filter((e) => e.factKind === "predicate" && e.factKey === factKind);
  return sources.flatMap((source) =>
    readers.map((reader) => ({ ...reader, sourcePrintId, factKind, factKey: source.factKey })),
  );
}

// Include condition, slot and multiplicity. Replacing one edge by a duplicate must fail.
export function edgeKey(e: ReverseDependencyEdge): string {
  return JSON.stringify([
    e.factKind,
    e.factKey,
    e.sourcePrintId,
    e.readerKind,
    e.readerRef,
    e.readerPrintId,
    e.readerSlotKey,
    e.condition,
  ]);
}
export function dependencyDifferences(
  expected: readonly ReverseDependencyEdge[],
  actual: readonly ReverseDependencyEdge[],
): string[] {
  const counts = new Map<string, number>();
  for (const e of expected) {
    const k = edgeKey(e);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const extras: string[] = [];
  for (const e of actual) {
    const k = edgeKey(e);
    const remaining = counts.get(k) ?? 0;
    if (!remaining) extras.push("extra_reverse_dependency: " + k);
    else if (remaining === 1) counts.delete(k);
    else counts.set(k, remaining - 1);
  }
  return [...counts].map(([k, n]) => "missing_reverse_dependency: " + k + " x" + n).concat(extras);
}
export function sameDependencies(
  expected: readonly ReverseDependencyEdge[],
  actual: readonly ReverseDependencyEdge[],
): boolean {
  return (
    (expected.length === actual.length &&
      expected.every((e, i) => edgeKey(e) === edgeKey(actual[i]!))) ||
    (expected.length === actual.length && dependencyDifferences(expected, actual).length === 0)
  );
}
