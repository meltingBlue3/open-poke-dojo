import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { normalizeLoose } from "./text.js";
import type {
  Matrix09CrossCheck,
  Matrix09Member,
  NormalizedPrintArchive,
  RawSlotRecord,
} from "./types.js";

// Pin the reviewed JSON independently of the path, file indentation and line endings.
// This authenticates the reference only. Source and archive membership are checked below.
const MATRIX_DIGEST = "b75d5e471b06e2a5cf098be70270b128672e581d91af5a8a9bcb06ae8bfe84d4";

interface Row {
  id: string;
  n: string;
  f: number;
  p: number;
  k?: string;
  t?: string;
  sentinel?: string;
  attribute?: number;
  cost?: string | null;
  dmg?: string | null;
  tags?: string[];
  direct?: string;
  gId?: string;
}

type Entry = [number, string, string, string[], string[], string[], string | null];
interface Matrix {
  rows: Row[];
  variants: Row[];
  powers: Row[];
  noText: Row[];
  basic: Row[];
  printIndex: Entry[];
  gaps: { id: string; probe: string; lines: string[] }[];
  interactions: { id: string; examples: string[] }[];
  rules: { id: string; tags: string[] }[];
}

function candidateRefs(matrix: Matrix, rows: Row[]) {
  const refs = new Map<string, Set<string>>();
  function add(id: string, ...values: string[]) {
    const set = refs.get(id) ?? new Set<string>();
    for (const value of values) if (value) set.add(value);
    refs.set(id, set);
  }
  for (const row of rows) add(row.id, row.direct ?? "", row.gId ?? "", ...(row.tags ?? []));
  for (const rule of matrix.rules) add(rule.id, ...rule.tags);
  for (const gap of matrix.gaps) for (const id of gap.lines) add(id, gap.id, gap.probe);
  for (const pair of matrix.interactions) for (const id of pair.examples) add(id, pair.id);
  return refs;
}

function sourceField(kind: string) {
  switch (kind) {
    case "D":
    case "E":
      return "abilityItemList";
    case "F":
      return "cardFeatureItemList";
    case "V":
      return "skills";
    case "B":
      return "energyType";
    default:
      return "ruleText";
  }
}

function body(archive: NormalizedPrintArchive, slot: RawSlotRecord) {
  return slot.kind === "T" ? archive.trainer?.legacyBodyKey : slot.rawText;
}

function compareSlot(
  archive: NormalizedPrintArchive,
  slot: RawSlotRecord,
  row: Row,
  order: number,
) {
  const differences: string[] = [];
  const rawDifferences: string[] = [];
  function check(field: string, expected: unknown, actual: unknown, loose = false) {
    if (expected === actual) return;
    const message = `${field}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`;
    if (
      loose &&
      typeof expected === "string" &&
      typeof actual === "string" &&
      normalizeLoose(expected) === normalizeLoose(actual)
    ) {
      rawDifferences.push(message);
    } else differences.push(message);
  }
  const kind = row.id.charAt(0);
  const field = sourceField(kind);
  const suffix = field === "energyType" || field === "ruleText" ? "" : `[${order}]`;
  check("printId", archive.printId, slot.printId);
  check("kind", kind, slot.kind);
  check("originalOrder", order, slot.originalOrder);
  check("sourceFieldPath", `detail.${field}${suffix}`, slot.sourceFieldPath);
  check("slotKey", `${archive.printId}:${kind}:${order}`, slot.slotKey);
  check("name", row.n, slot.rawName, kind === "E");
  check("cost", row.cost ?? null, slot.cost?.raw ?? null);
  check("damage", row.dmg ?? null, slot.damage?.raw ?? null);
  if (kind === "E" || kind === "D" || row.k === "力量招式") {
    // The frozen source omits these fields. Explicit null is a different observation.
    if (row.cost == null) check("cost presence", "missing_key", slot.cost?.missingness);
    if (row.dmg == null) check("damage presence", "missing_key", slot.damage?.missingness);
  }
  if (kind === "V") check("powerForm", row.k === "力量特性" ? "feature" : "attack", slot.powerForm);
  if (kind === "B") {
    check("attribute", row.attribute, archive.baseFacts.attributeCode);
    check("text", null, slot.rawText || null);
  } else if (kind === "T") {
    // 04/09 strips boilerplate and normalizes the proprietary text. Prove that
    // the segments refer to this slot, not a stale result for the same name.
    check("segments", slot.rawText ?? "", archive.trainer?.segments.map((s) => s.rawText).join(""));
    check("text", row.t, body(archive, slot), true);
  } else {
    if (kind === "D") check("sentinel", row.sentinel, slot.sentinelRaw);
    // N variants differ even by full-width punctuation. Never fold them.
    check("text", row.sentinel ?? row.t, slot.rawText, kind === "E");
  }
  return { differences, rawDifferences };
}

function loadMatrix09(path: string) {
  const matrix = JSON.parse(readFileSync(path, "utf8")) as Matrix;
  const digest = createHash("sha256").update(JSON.stringify(matrix)).digest("hex");
  return { matrix, digest };
}

// A matching surviving slot is not evidence that no other slot or rule box
// was omitted. Expose only the independently pinned per-print expectations.
export function readReviewedPrintIndex(path: string) {
  const { matrix, digest } = loadMatrix09(path);
  if (digest !== MATRIX_DIGEST) throw Error("Unrecognized reviewed 09 matrix");
  const entries = new Map(
    matrix.printIndex.map(
      ([id, name, category, members, signals, , mark]) =>
        [id, { name, category, members, signals, mark }] as const,
    ),
  );
  // Only direct main-table attack members. A candidate label is necessary, never
  // sufficient: callers still verify the complete original slot and whole print.
  const templates = new Map(
    matrix.rows.filter((r) => r.k === "招式" && r.direct).map((r) => [r.id, r.direct!]),
  );
  return {
    digest,
    lookup: (id: number) => entries.get(id),
    attackTemplate: (id: string) => templates.get(id),
  };
}

/** Public source-spec projection: no raw source, receipt, or candidate extraction. */
export function readReviewedMatrixLeadCounts(path: string) {
  const { matrix, digest } = loadMatrix09(path);
  if (digest !== MATRIX_DIGEST) throw Error("Unrecognized reviewed 09 matrix");
  const templates = ["L07", "L14", "L21"] as const;
  const leads = templates.map((template) => {
    const rows = matrix.rows.filter((row) => row.id.startsWith("E") && row.direct === template);
    const members = new Set(rows.map((row) => row.id));
    let printReferences = 0;
    let slotReferences = 0;
    for (const [, , , slots] of matrix.printIndex) {
      const count = slots.filter((id) => members.has(id)).length;
      slotReferences += count;
      if (count) printReferences++;
    }
    return { template, distinctDirectRows: members.size, printReferences, slotReferences, members };
  });
  const union = new Set(leads.flatMap((lead) => [...lead.members]));
  let printsWithDirectLead = 0;
  let printsWithOnlyLeadOrTextlessSlotsAndNoSignals = 0;
  let indexedSlotReferences = 0;
  for (const [, , category, slots, signals] of matrix.printIndex) {
    indexedSlotReferences += slots.length;
    if (!slots.some((id) => union.has(id))) continue;
    printsWithDirectLead++;
    if (
      category === "1" &&
      !signals.length &&
      slots.every((id) => union.has(id) || id.startsWith("D"))
    )
      printsWithOnlyLeadOrTextlessSlotsAndNoSignals++;
  }
  return {
    kind: "recipe_matrix_lead_diagnostic" as const,
    schemaVersion: 1,
    reviewOnly: true,
    sourceBasis: "reviewed_matrix_not_raw_source" as const,
    reviewedMatrixSha256: digest,
    indexedPrints: matrix.printIndex.length,
    indexedSlotReferences,
    printsWithDirectLead,
    printsWithOnlyLeadOrTextlessSlotsAndNoSignals,
    templates: leads.map(({ template, distinctDirectRows, printReferences, slotReferences }) => ({
      template,
      distinctDirectRows,
      printReferences,
      slotReferences,
    })),
  };
}

export function crossCheckAgainstMatrix09(
  archives: readonly NormalizedPrintArchive[],
  matrix09Path: string,
): Matrix09CrossCheck {
  const { matrix, digest } = loadMatrix09(matrix09Path);
  const baselineMismatches: string[] = [];
  if (digest !== MATRIX_DIGEST) baselineMismatches.push(`unrecognized 09 baseline: ${digest}`);
  const rows = [
    ...matrix.rows,
    ...matrix.variants,
    ...matrix.noText,
    ...matrix.basic,
    ...matrix.powers,
  ];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const variantCounts = new Map<string, number>();
  for (const variant of matrix.variants) {
    const parent = variant.id.split(".")[0]!;
    variantCounts.set(parent, (variantCounts.get(parent) ?? 0) + variant.f);
  }
  for (const [id, total] of variantCounts) {
    const parent = byId.get(id);
    if (!parent || total !== parent.f)
      baselineMismatches.push(`${id}: inconsistent variant frequencies (${total})`);
  }
  if (byId.size !== rows.length) baselineMismatches.push("duplicate 09 catalog ID");
  const refs = candidateRefs(matrix, rows);
  const index = new Map(matrix.printIndex.map((entry) => [entry[0], entry]));
  if (index.size !== matrix.printIndex.length) baselineMismatches.push("duplicate 09 print");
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
  let matchedPrints = true;

  for (const archive of archives) {
    const { printId, rawSlots, rawName, baseFacts } = archive;
    const entry = index.get(printId);
    if (seen.has(printId)) {
      matchedPrints = false;
      memberMismatches.push(`duplicate print ${printId}`);
    }
    seen.add(printId);
    if (!entry) addedPrints.push(printId);
    else if (
      rawName !== entry[1] ||
      baseFacts.printedCategory !== ["", "pokemon", "trainer", "energy"][Number(entry[2])] ||
      baseFacts.regulationMarkText !== entry[6]
    ) {
      matchedPrints = false;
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
      if (differences.length)
        memberMismatches.push(
          `${slot.slotKey} (${expectedId ?? "new"}): ${differences.join("; ")}`,
        );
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
  }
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
