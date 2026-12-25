import { normalizeLoose } from "./text.js";
import type {
  NormalizedPrintArchive,
  Matrix09CrossCheck,
  Matrix09Member,
  RawSlotRecord,
} from "./types.js";
import { baseline, loadMatrix09 } from "./matrix-baseline.js";
import { body, sourceField, compareSlot } from "./matrix-slot.js";
export { readReviewedPrintIndex } from "./matrix-baseline.js";
type Baseline = ReturnType<typeof baseline>;
function newComparison() {
  const slotMembers: Record<string, Matrix09Member> = Object.create(null) as Record<
    string,
    Matrix09Member
  >;
  const slotsByMember: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  const memberMismatches: string[] = [];
  const slotCountMismatches: string[] = [];
  const ruleSignalMismatches: string[] = [];
  const addedPrints: number[] = [];
  const seen = new Set<number>();
  const affected = new Set<number>();
  const mismatchedParents = new Set<string>();
  const matchedPrints = true;

  return {
    slotMembers,
    slotsByMember,
    memberMismatches,
    slotCountMismatches,
    ruleSignalMismatches,
    addedPrints,
    seen,
    affected,
    mismatchedParents,
    matchedPrints,
  };
}
type Comparison = ReturnType<typeof newComparison>;
function compareIdentity(archive: NormalizedPrintArchive, matrix: Baseline, state: Comparison) {
  const { index } = matrix;
  const { seen, memberMismatches, addedPrints, slotCountMismatches, ruleSignalMismatches } = state;
  const { printId, rawSlots, rawName, baseFacts } = archive;
  const entry = index.get(printId);
  if (seen.has(printId)) {
    state.matchedPrints = false;
    memberMismatches.push(`duplicate print ${printId}`);
  }
  seen.add(printId);
  if (!entry) addedPrints.push(printId);
  else if (
    rawName !== entry[1] ||
    baseFacts.printedCategory !== ["", "pokemon", "trainer", "energy"][Number(entry[2])] ||
    baseFacts.regulationMarkText !== entry[6]
  ) {
    state.matchedPrints = false;
    memberMismatches.push(
      `print ${printId}: expected ${JSON.stringify([entry[1], entry[2], entry[6]])}, got ${JSON.stringify([rawName, baseFacts.printedCategory, baseFacts.regulationMarkText])}`,
    );
  }
  const expected = entry?.[3] ?? [];
  if (rawSlots.length !== expected.length)
    slotCountMismatches.push(
      `print ${printId} (${rawName}): pipeline slots=${rawSlots.length} vs 09 slots=${expected.length}`,
    );
  const signals = archive.ruleSignals.map((s) => String(s.id));
  const expectedSignals = entry?.[4] ?? [];
  for (const id of new Set([...signals, ...expectedSignals])) {
    if (!signals.includes(id)) ruleSignalMismatches.push(`${id}: missing print ${printId}`);
    else if (!expectedSignals.includes(id))
      ruleSignalMismatches.push(`${id}: extra print ${printId}`);
    else if (signals.indexOf(id) !== signals.lastIndexOf(id))
      ruleSignalMismatches.push(`${id}: duplicate print ${printId}`);
  }

  return { expected, signals };
}
function reorderHint(
  archive: NormalizedPrintArchive,
  slot: RawSlotRecord,
  target: ExpectedSlot | undefined,
  expectedSlots: ExpectedSlot[],
  matrix: Baseline,
  differences: string[],
  field: string,
  order: number,
) {
  const { byId } = matrix;
  if (differences.length && target) {
    const moved = expectedSlots.find((other) => {
      const candidate = byId.get(other.id);
      return (
        other.field === field &&
        other.order !== order &&
        candidate &&
        compareSlot(archive, slot, candidate, slot.originalOrder).differences.length === 0
      );
    });
    if (moved)
      differences.push(
        `possible reorder: ${moved.id} at ${field}[${moved.order}], review position references`,
      );
  }
}
function compareParent(
  archive: NormalizedPrintArchive,
  slot: RawSlotRecord,
  row: ReturnType<Baseline["byId"]["get"]>,
  expectedId: string | null,
  matrix: Baseline,
  state: Comparison,
  differences: string[],
) {
  const { slotMembers, affected, mismatchedParents } = state;
  const { variantCounts, byId } = matrix;
  const { printId } = archive;
  if (slotMembers[slot.slotKey]) differences.push("duplicate slot key");
  if (expectedId && variantCounts.has(expectedId))
    differences.push("parent cannot replace exact member");
  const parentId = row?.id.includes(".") ? row.id.split(".")[0]! : null;
  const parent = parentId ? byId.get(parentId) : undefined;
  if (parentId && !parent) differences.push("missing parent");
  if (parent) {
    const actual = body(archive, slot);
    const display = slot.kind === "T" ? normalizeLoose(parent.t ?? "") : parent.t;
    if (actual !== display) {
      affected.add(printId);
      if (parent.p === printId) mismatchedParents.add(parent.id);
    }
  }
  return parentId;
}
function recordMember(
  slot: RawSlotRecord,
  expectedId: string | null,
  parentId: string | null,
  differences: string[],
  rawDifferences: string[],
  signals: string[],
  matrix: Baseline,
  state: Comparison,
) {
  const { baselineMismatches, refs } = matrix;
  const { slotMembers, slotsByMember, memberMismatches } = state;
  if (differences.length)
    memberMismatches.push(`${slot.slotKey} (${expectedId ?? "new"}): ${differences.join("; ")}`);
  const memberId = differences.length || baselineMismatches.length ? null : expectedId;
  const clues = new Set<string>();
  if (memberId) {
    for (const id of [memberId, parentId, ...signals]) {
      if (!id) continue;
      if (!signals.includes(id)) (slotsByMember[id] ??= []).push(slot.slotKey);
      if (signals.includes(id)) clues.add(id);
      for (const ref of refs.get(id) ?? []) clues.add(ref);
    }
  }
  slotMembers[slot.slotKey] = {
    expectedId,
    memberId,
    parentId: memberId ? parentId : null,
    refs: [...clues].sort(),
    differences,
    rawDifferences,
  };
}
type ExpectedSlot = { id: string; field: string; order: number };
function compareArchiveSlots(
  archive: NormalizedPrintArchive,
  matrix: Baseline,
  state: Comparison,
  expected: string[],
  signals: string[],
) {
  const { printId, rawSlots } = archive;
  const { byId } = matrix;
  const { memberMismatches } = state;
  // D and E share one source array. Count occurrences, including repeated IDs.
  const positions = new Map<string, number>();
  const expectedSlots = expected.map((id) => {
    const field = sourceField(id.charAt(0));
    const order = (positions.get(field) ?? 0) + 1;
    positions.set(field, order);
    return { id, field, order };
  });
  // A missing ability on a trainer must not erase an independent body match.
  // Keep array order within each field; whole-archive reorder is checked separately.
  const grouped = rawSlots.length !== expected.length;
  const remaining = grouped ? [...rawSlots] : [];
  for (let i = 0; i < expectedSlots.length || remaining.length; i++) {
    const target = expectedSlots[i];
    const expectedId = target?.id ?? null;
    const field = target?.field ?? "";
    const order = target?.order ?? 1;
    const row = expectedId ? byId.get(expectedId) : undefined;
    const pos = target ? remaining.findIndex((s) => sourceField(s.kind) === field) : 0;
    const slot = grouped ? (pos < 0 ? undefined : remaining.splice(pos, 1)[0]) : rawSlots[i];
    if (!slot) {
      memberMismatches.push(`print ${printId} missing ${field}[${order}] ${String(expectedId)}`);
      continue;
    }
    const { differences, rawDifferences } = row
      ? compareSlot(archive, slot, row, order)
      : {
          differences: [expectedId ? `unknown member ${expectedId}` : "outside 09 catalog"],
          rawDifferences: [],
        };
    reorderHint(archive, slot, target, expectedSlots, matrix, differences, field, order);
    const parentId = compareParent(archive, slot, row, expectedId, matrix, state, differences);
    recordMember(slot, expectedId, parentId, differences, rawDifferences, signals, matrix, state);
  }
}
export function crossCheckAgainstMatrix09(
  archives: readonly NormalizedPrintArchive[],
  matrix09Path: string,
): Matrix09CrossCheck {
  const loaded = loadMatrix09(matrix09Path);
  const matrix = baseline(loaded.matrix, loaded.digest);
  const state = newComparison();
  for (const archive of archives) {
    const { expected, signals } = compareIdentity(archive, matrix, state);
    compareArchiveSlots(archive, matrix, state, expected, signals);
  }
  const { index, rows, baselineMismatches, variantCounts } = matrix;
  const {
    seen,
    slotCountMismatches,
    ruleSignalMismatches,
    memberMismatches,
    slotsByMember,
    slotMembers,
    addedPrints,
    affected,
    mismatchedParents,
  } = state;
  let { matchedPrints } = state;
  const missingPrints = [...index.keys()].filter((id) => !seen.has(id));
  for (const id of missingPrints) {
    slotCountMismatches.push(`print ${id} missing in pipeline archives`);
    for (const signal of index.get(id)![4])
      ruleSignalMismatches.push(`${signal}: missing print ${id}`);
  }
  for (const row of rows) {
    const actual = slotsByMember[row.id]?.length ?? 0;
    if (actual !== row.f)
      memberMismatches.push(`${row.id} frequency: expected ${row.f}, got ${actual}`);
  }
  matchedPrints &&= addedPrints.length === 0 && missingPrints.length === 0;
  const matchedTotalSlots = slotCountMismatches.length === 0;
  const matchedRuleSignalSets = ruleSignalMismatches.length === 0;
  return {
    trustedBaseline: baselineMismatches.length === 0,
    baselineMismatches,
    matchedPrints,
    matchedTotalSlots,
    matchedRuleSignalSets,
    matchedMembers:
      matchedPrints && matchedTotalSlots && matchedRuleSignalSets && memberMismatches.length === 0,
    memberMismatches,
    addedPrints,
    missingPrints,
    slotMembers,
    slotsByMember,
    slotCountMismatches,
    ruleSignalMismatches,
    multiTextParentsTotal: variantCounts.size,
    multiTextRepVsDisplayMismatchGroups: mismatchedParents.size,
    multiTextAffectedPrintsIfParentApplied: affected.size,
  };
}
