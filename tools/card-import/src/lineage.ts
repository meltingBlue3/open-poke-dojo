import {
  codepointLength,
  isWholeFieldSentinel,
  lineBreakSearchKey,
  normalizeLoose,
} from "./text.js";
import {
  CLEANING_RULES_VERSION,
  type FrozenRawRecord,
  type Matrix09CrossCheck,
  type NormalizedPrintArchive,
  type RawSlotRecord,
} from "./types.js";

// Paths are relative to the same print in material 02. Array ordinals start
// at one. Text offsets count decoded Unicode codepoints in the original field.
const baseKeys = [
  "cardName",
  "cardType",
  "cardTypeText",
  "hp",
  "attribute",
  "retreatCost",
  "evolveText",
  "weaknessType",
  "weaknessFormula",
  "resistanceType",
  "resistanceFormula",
  "pokemonType",
  "pokemonCategory",
  "specialCard",
  "featureFlag",
  "regulationMark",
  "regulationMarkText",
  "trainerType",
  "trainerTypeText",
  "energyType",
  "energyTypeText",
  "ruleText",
] as const;
const children = {
  abilityItemList: ["abilityName", "abilityText", "abilityCost", "abilityDamage"],
  cardFeatureItemList: ["featureName", "featureDesc"],
  skills: ["related", "type", "name", "desc", "cost", "damage"],
} as const;
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });

// Unchanged runs map identically with the cumulative offset from earlier edits.
// A replacement maps to the entire source cluster, even when NFKC expands it.
function textView(raw: string) {
  const loose = normalizeLoose(raw);
  const span = { start: 0, end: codepointLength(raw) };
  const breaks = Array.from(raw.matchAll(/\\n|\r\n|[\r\n|]/gu), (m) => ({
    start: codepointLength(raw.slice(0, m.index)),
    rawText: m[0],
  }));
  const lineBreaks = breaks.length ? { breaks, lineBreakSearchKey: lineBreakSearchKey(raw) } : {};
  if (loose === raw) return { span, ...lineBreaks };
  const edits: [number, number, string][] = [];
  let offset = 0;
  for (const { segment } of graphemes.segment(raw)) {
    // A zero-width non-joiner may be grouped with an adjacent symbol.
    // Split it back out unless a composition actually crosses that boundary.
    const points = Array.from(segment);
    const units =
      points.length > 1 && points.map(normalizeLoose).join("") === normalizeLoose(segment)
        ? points
        : [segment];
    for (const unit of units) {
      const end = offset + codepointLength(unit);
      const replacement = normalizeLoose(unit);
      if (replacement !== unit) edits.push([offset, end, replacement]);
      offset = end;
    }
  }
  return { span, loose, edits, ...lineBreaks };
}

function describe(value: unknown, allowSentinel = false) {
  if (value === undefined) return { state: "missing_key" };
  if (value === null) return { state: "explicit_null" };
  if (Array.isArray(value))
    return { state: value.length ? "present" : "empty_array", length: value.length };
  if (typeof value === "string") {
    const state = !value.trim()
      ? "empty_or_whitespace"
      : allowSentinel && isWholeFieldSentinel(value)
        ? "sentinel"
        : "present";
    return { state, raw: value, ...textView(value) };
  }
  if (typeof value === "number")
    return { state: value === 0 ? "explicit_zero" : "present", raw: value };
  return { state: "unparseable", type: typeof value };
}

function slotFields(detail: Record<string, unknown>, slot: RawSlotRecord) {
  const source =
    slot.kind === "V"
      ? "skills"
      : slot.kind === "F"
        ? "cardFeatureItemList"
        : slot.kind === "E" || slot.kind === "D"
          ? "abilityItemList"
          : null;
  if (!source)
    return slot.kind === "T"
      ? ["detail.trainerType", "detail.trainerTypeText", "detail.ruleText"]
      : [
          "row.name",
          "detail.energyType",
          "detail.energyTypeText",
          "detail.attribute",
          "detail.ruleText",
        ];
  const array = detail[source];
  const entry: unknown = Array.isArray(array) ? array[slot.originalOrder - 1] : null;
  if (!entry || typeof entry !== "object" || Array.isArray(entry))
    throw new Error("Lost source for " + slot.slotKey);
  const fields = entry as Record<string, unknown>;
  return Object.fromEntries(
    children[source].map((key) => [
      key,
      describe(fields[key], source === "abilityItemList" || key === "damage"),
    ]),
  );
}

function describeFields(record: FrozenRawRecord, detail: Record<string, unknown>) {
  const fields: Record<string, ReturnType<typeof describe>> = {};
  const missing: string[] = [];
  for (const key of baseKeys) {
    const path = "detail." + key;
    if (!Object.hasOwn(detail, key)) missing.push(path);
    else fields[path] = describe(detail[key]);
  }
  for (const key of ["name", "card_type"] as const)
    fields["row." + key] = describe(record.row[key]);
  for (const key of ["name", "cardType", "pokemonType", "specialCard", "energyType"]) {
    if (record.parsedList && Object.hasOwn(record.parsedList, key))
      fields["list." + key] = describe(record.parsedList[key]);
    else missing.push("list." + key);
  }
  for (const key of Object.keys(children)) fields["detail." + key] = describe(detail[key]);

  return { fields, missing };
}

function describeSlots(
  archive: NormalizedPrintArchive,
  detail: Record<string, unknown>,
  printId: number,
  detached: boolean,
  slotMembers?: Matrix09CrossCheck["slotMembers"],
) {
  const slots = detached
    ? []
    : archive.rawSlots.map((slot) => {
        if (slot.printId !== printId) throw new Error("Cross-print source slot " + slot.slotKey);
        const member = slotMembers?.[slot.slotKey];
        const zeroCost = archive.decisionApplications.some(
          (d) =>
            d.slotKey === slot.slotKey &&
            d.fieldPath === "abilityCost" &&
            d.outcome === "applied" &&
            Array.isArray(d.adoptedValue) &&
            d.adoptedValue.length === 0,
        );
        return {
          slotKey: slot.slotKey,
          sourceFieldPath: slot.sourceFieldPath,
          originalOrder: slot.originalOrder,
          fields: slotFields(detail, slot),
          ...(zeroCost
            ? { cost: [] }
            : slot.cost?.parseComplete
              ? { cost: slot.cost.knownCodes }
              : {}),
          // The key targets the adopted parsed fields in 03. Never copy an entire
          // catalog signature or treat a matrix candidate as an additional slot.
          memberId: member?.memberId ?? null,
          parentId: member?.parentId ?? null,
          ...(member && member.expectedId !== member.memberId
            ? { expectedId: member.expectedId }
            : {}),
          ...(slot.disposition ? { disposition: slot.disposition } : {}),
        };
      });
  return slots;
}

function describeRuleText(
  detail: Record<string, unknown>,
  archive: NormalizedPrintArchive,
  detached: boolean,
  trainer: NormalizedPrintArchive["trainer"],
) {
  const ruleText = typeof detail["ruleText"] === "string" ? detail["ruleText"] : "";
  const segments =
    trainer?.segments ??
    (detached || !ruleText
      ? []
      : [
          {
            role: archive.baseFacts.printedCategory === "energy" ? "energy_body" : "rule_box",
            span: { start: 0, end: codepointLength(ruleText) },
            rawText: ruleText,
          },
        ]);
  // Preserve printed numbers even if the reward is disputed. These are text
  // references only. They do not set an adopted prize count.
  const rewards =
    detached || archive.baseFacts.printedCategory !== "pokemon"
      ? []
      : Array.from(ruleText.matchAll(/拿取\s*(\d+)\s*张奖赏卡/gu), (m) => {
          const start = codepointLength(ruleText.slice(0, m.index));
          return {
            span: { start, end: start + codepointLength(m[0]) },
            rawText: m[0],
            literal: m[1],
          };
        });
  return { segments, rewards };
}

export function buildLineage(
  record: FrozenRawRecord,
  archive: NormalizedPrintArchive,
  slotMembers?: Matrix09CrossCheck["slotMembers"],
) {
  const { printId } = record;
  if (archive.printId !== printId || record.row.id !== printId)
    throw new Error("Lineage print identity mismatch");
  const detail = record.parsedDetail ?? {};
  const detached =
    record.crossLocationIssues.length > 0 ||
    archive.findings.some((f) => f.fieldPath === "identity" && f.severity === "blocking_print");
  const trainer = detached ? undefined : archive.trainer;
  const { fields, missing } = describeFields(record, detail);
  const slots = describeSlots(archive, detail, printId, detached, slotMembers);
  const { segments, rewards } = describeRuleText(detail, archive, detached, trainer);
  return {
    printId,
    rawName: record.row.name,
    cleaningRulesVersion: CLEANING_RULES_VERSION,
    detached,
    fields,
    missing,
    slots,
    segments,
    rewards,
    ...(trainer
      ? {
          rawSubtype: trainer.rawSubtype,
          adoptedSubtype: trainer.adoptedSubtype,
          reclassifiedFromRaw: trainer.reclassifiedFromRaw,
          hasGluedLegacyToolPrefix: trainer.hasGluedLegacyToolPrefix,
          legacyBodyKey: trainer.legacyBodyKey,
          cleanBodyKey: trainer.cleanBodyKey,
        }
      : {}),
    ruleSignals: detached
      ? []
      : archive.ruleSignals.map((signal) => ({
          ...signal,
          sourcePaths: signal.evidence.map((e) => {
            const key = e.split(":")[0]!;
            return key === "name" ? "row.name" : "detail." + key;
          }),
        })),
    grants: detached
      ? []
      : archive.grantedPowers.map((g) => ({
          sourceSlotKey: g.sourceSlotKey,
          ...(g.adoptedAttack ? { adoptedAttack: g.adoptedAttack } : {}),
          sourcePath: g.sourcePath,
          powerKind: g.powerKind,
          sharedLimit: g.sharedLimit,
          authorization: g.authorization.span,
          host: g.host.span,
          title: g.title?.span ?? null,
          name: g.name?.span ?? null,
          symbols: g.symbols?.span ?? null,
          damage: g.damage?.span ?? null,
          requirements: g.requirements?.span ?? null,
          effect: g.effect?.span ?? null,
          limit: g.limit?.span ?? null,
        })),
    adopted: detached
      ? null
      : {
          ...archive.baseFacts,
          attributeInputs:
            archive.baseFacts.attributeSource === "basic_energy_name_map"
              ? ["row.name", "detail.energyType", "detail.energyTypeText", "detail.attribute"]
              : ["detail.attribute"],
        },
    corrections: detached
      ? []
      : archive.decisionApplications.map(
          ({ decisionId, revision, slotKey, fieldPath, outcome, adoptedValue }) => ({
            decisionId,
            revision,
            slotKey,
            fieldPath,
            outcome,
            ...(outcome === "applied" ? { adoptedValue } : {}),
          }),
        ),
    findingKeys: archive.findings.map((f) => f.findingKey),
  };
}
