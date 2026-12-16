import type { CleanedPrintIntermediate } from "./cleaning.js";
import type {
  CorrectionDecision,
  DecisionApplication,
  Finding,
  FrozenRawRecord,
  NormalizedPrintArchive,
  ReviewIssue,
} from "./types.js";

/**
 * Built-in audited baseline correction decisions documented in Spec 13 Appendix 4 §5.
 */
export const DEFAULT_AUDITED_DECISIONS: readonly CorrectionDecision[] = [
  {
    decisionId: "dec-historical-tool-reclass-12401-12405",
    revision: 1,
    status: "approved",
    actionType: "reclassify_trainer_subtype",
    scope: {
      region: "CN",
      language: "zh-CN",
      printIds: [12401, 12402, 12404, 12405],
      effectiveFrom: "2026-01-01T00:00:00Z",
      effectiveTo: null,
    },
    precondition: {
      expectedCardType: "2",
      fieldPath: "detail.trainerType",
      expectedRawValue: "1",
      requireOldToolBoilerplate: true,
    },
    adoptedValue: "pokemon_tool",
    evidence:
      "Spec 13 App 3 §2.1 & App 4 §5.1: CSVH1C prints 12401/12402/12404/12405 carry complete tool boilerplate while raw trainerType='1' (物品).",
  },
  {
    decisionId: "dec-e0766-gx-extra-energy",
    revision: 1,
    status: "approved",
    actionType: "interpret_cost_code12",
    scope: {
      region: "CN",
      language: "zh-CN",
      printIds: [1716, 1938, 2800, 2890, 2891],
      effectiveFrom: "2026-01-01T00:00:00Z",
      effectiveTo: null,
    },
    precondition: {
      expectedCardName: "玛夏多&怪力GX",
      expectedCardType: "1",
      fieldPath: "abilityCost",
      expectedRawValue: "6,6,11,12",
    },
    adoptedValue: {
      baseRequired: [6, 6, 11],
      extraCondition: { additionalEnergyUnits: 1, effect: "next_opponent_turn_survive_10hp" },
    },
    evidence:
      "Spec 07 §6.5 & Spec 13 App 4 §5.2: Official CN product page 16336 confirms 2 Fighting + 1 Colorless base cost and +1 extra energy bonus.",
  },
];

function isWithinEffectiveWindow(effectiveAt: string, from: string, to: string | null): boolean {
  const atMs = Date.parse(effectiveAt);
  const fromMs = Date.parse(from);
  if (Number.isNaN(atMs) || Number.isNaN(fromMs)) return false;
  if (atMs < fromMs) return false;
  if (to !== null) {
    const toMs = Date.parse(to);
    if (Number.isNaN(toMs) || atMs >= toMs) return false;
  }
  return true;
}

function readPreconditionRawValue(
  rec: FrozenRawRecord,
  cleaned: CleanedPrintIntermediate,
  decision: CorrectionDecision,
): { readonly rawValue: unknown; readonly slotKey: string | null } {
  const fp = decision.precondition.fieldPath;
  const d = rec.parsedDetail ?? {};

  if (fp === "detail.trainerType") {
    return {
      rawValue:
        d["trainerType"] !== undefined && d["trainerType"] !== null
          ? String(d["trainerType"])
          : null,
      slotKey: `${rec.printId}:T:1`,
    };
  }
  if (fp === "abilityCost") {
    const slot =
      decision.scope.slotOrder !== undefined
        ? cleaned.rawSlots.find(
            (s) =>
              (s.kind === "E" || s.kind === "D") && s.originalOrder === decision.scope.slotOrder,
          )
        : (cleaned.rawSlots.find(
            (s) =>
              (s.kind === "E" || s.kind === "D") &&
              s.cost?.raw === String(decision.precondition.expectedRawValue ?? ""),
          ) ?? cleaned.rawSlots.find((s) => s.kind === "E" || s.kind === "D"));
    return { rawValue: slot?.cost?.raw ?? null, slotKey: slot?.slotKey ?? null };
  }
  if (fp.startsWith("detail.")) {
    const key = fp.slice("detail.".length);
    return { rawValue: key in d ? d[key] : null, slotKey: null };
  }
  return { rawValue: null, slotKey: null };
}

function isUpstreamAlreadyAdopted(
  rec: FrozenRawRecord,
  cleaned: CleanedPrintIntermediate,
  decision: CorrectionDecision,
  rawValue: unknown,
): boolean {
  if (decision.actionType === "reclassify_trainer_subtype") {
    return (
      decision.adoptedValue === "pokemon_tool" &&
      rawValue === "4" &&
      cleaned.trainer?.rawSubtype === "pokemon_tool"
    );
  }
  return rawValue === decision.adoptedValue;
}

/**
 * Stage 5: Evaluate approved CorrectionDecisions against a cleaned print,
 * handling reuse, upstream fix detection (P28), 3rd-value invalidation (P28),
 * misbound identity rejection (P26), effective-window boundaries (P30), and conflicts (P29).
 */
export function applyDecisionsToPrint(
  rec: FrozenRawRecord,
  cleaned: CleanedPrintIntermediate,
  decisions: readonly CorrectionDecision[],
  env: { readonly region: string; readonly language: string; readonly effectiveAt: string },
): NormalizedPrintArchive {
  const applications: DecisionApplication[] = [];
  const findings: Finding[] = [...cleaned.findings];
  const supersededIds = new Set(
    decisions
      .filter((d) => d.status === "approved" && d.supersedesDecisionId)
      .map((d) => d.supersedesDecisionId!),
  );

  // Filter decisions explicitly targeting this printId
  const candidates = decisions.filter(
    (d) =>
      d.status === "approved" &&
      !supersededIds.has(d.decisionId) &&
      d.scope.region === env.region &&
      d.scope.language === env.language &&
      d.scope.printIds.includes(rec.printId),
  );

  // Detect conflicting approved decisions targeting the same (fieldPath, slotOrder) without supersession (P29)
  const activeByField = new Map<string, CorrectionDecision[]>();
  const resolvedOutcomes = new Map<
    string,
    { decision: CorrectionDecision; slotKey: string | null }
  >();

  for (const dec of candidates) {
    if (!isWithinEffectiveWindow(env.effectiveAt, dec.scope.effectiveFrom, dec.scope.effectiveTo)) {
      applications.push({
        decisionId: dec.decisionId,
        revision: dec.revision,
        printId: rec.printId,
        slotKey: null,
        outcome: "rejected_out_of_effective_window",
        reason: `effectiveAt ${env.effectiveAt} outside [${dec.scope.effectiveFrom}, ${dec.scope.effectiveTo ?? "∞"})`,
      });
      continue;
    }

    // Check identity preconditions (guards against misbound notes like 9799 水水獭 vs 11161 捷拉奥拉VMAX, P26)
    if (
      dec.precondition.expectedCardName !== undefined &&
      dec.precondition.expectedCardName !== cleaned.rawName
    ) {
      applications.push({
        decisionId: dec.decisionId,
        revision: dec.revision,
        printId: rec.printId,
        slotKey: null,
        outcome: "rejected_identity_mismatch",
        reason: `Expected cardName '${dec.precondition.expectedCardName}' but print ${rec.printId} is '${cleaned.rawName}'`,
      });
      continue;
    }
    if (
      dec.precondition.expectedCardType !== undefined &&
      dec.precondition.expectedCardType !== rec.row.card_type
    ) {
      applications.push({
        decisionId: dec.decisionId,
        revision: dec.revision,
        printId: rec.printId,
        slotKey: null,
        outcome: "rejected_identity_mismatch",
        reason: `Expected cardType '${dec.precondition.expectedCardType}' but got '${String(rec.row.card_type)}'`,
      });
      continue;
    }

    const { rawValue, slotKey } = readPreconditionRawValue(rec, cleaned, dec);

    if (isUpstreamAlreadyAdopted(rec, cleaned, dec, rawValue)) {
      applications.push({
        decisionId: dec.decisionId,
        revision: dec.revision,
        printId: rec.printId,
        slotKey,
        outcome: "not_needed_upstream_fixed",
        reason: `Upstream raw value already matches adopted target (${String(rawValue)})`,
      });
      continue;
    }

    const rawMatches = rawValue === dec.precondition.expectedRawValue;
    const boilerplateMatches =
      !dec.precondition.requireOldToolBoilerplate ||
      Boolean(
        cleaned.trainer &&
        (cleaned.trainer.matchedBoilerplateIds.includes("tool_legacy_attach") ||
          cleaned.trainer.matchedBoilerplateIds.includes("tool_new_usage")),
      );

    if (!rawMatches || !boilerplateMatches) {
      applications.push({
        decisionId: dec.decisionId,
        revision: dec.revision,
        printId: rec.printId,
        slotKey,
        outcome: "invalidated_raw_changed",
        reason: `Precondition failed: expected raw=${String(dec.precondition.expectedRawValue)}, got raw=${String(rawValue)}`,
      });
      findings.push({
        findingKey: `${rec.printId}:${slotKey ?? "print"}:${dec.precondition.fieldPath}:decision_invalidated_${dec.decisionId}`,
        printId: rec.printId,
        slotKey,
        fieldPath: dec.precondition.fieldPath,
        code: "decision_invalidated_raw_changed",
        severity: "blocking_print",
        message: `Decision ${dec.decisionId} invalidated because raw value changed to '${String(rawValue)}'`,
        rawValue,
      });
      continue;
    }

    const fieldTargetKey = `${dec.precondition.fieldPath}:${slotKey ?? "print"}`;
    const list = activeByField.get(fieldTargetKey) ?? [];
    list.push(dec);
    activeByField.set(fieldTargetKey, list);
    resolvedOutcomes.set(dec.decisionId, { decision: dec, slotKey });
  }

  // Resolve applied vs conflicting decisions
  const resolvedFindingCodesBySlot = new Set<string>();

  for (const [fieldTargetKey, group] of activeByField) {
    const distinctValues = new Set(group.map((g) => JSON.stringify(g.adoptedValue)));
    if (distinctValues.size > 1) {
      // Unresolved conflict — never pick by timestamp or registration order (P29)
      for (const dec of group) {
        const meta = resolvedOutcomes.get(dec.decisionId)!;
        applications.push({
          decisionId: dec.decisionId,
          revision: dec.revision,
          printId: rec.printId,
          slotKey: meta.slotKey,
          outcome: "conflict_unresolved",
          reason: `Conflicting decisions on ${fieldTargetKey}: [${group.map((g) => g.decisionId).join(", ")}]`,
        });
      }
      findings.push({
        findingKey: `${rec.printId}:${fieldTargetKey}:decision_conflict`,
        printId: rec.printId,
        slotKey: resolvedOutcomes.get(group[0]!.decisionId)?.slotKey ?? null,
        fieldPath: group[0]!.precondition.fieldPath,
        code: "decision_conflict_unresolved",
        severity: "blocking_print",
        message: `Conflicting decisions on ${fieldTargetKey}`,
        rawValue: group.map((g) => g.decisionId),
      });
      continue;
    }

    for (const dec of group) {
      const meta = resolvedOutcomes.get(dec.decisionId)!;
      applications.push({
        decisionId: dec.decisionId,
        revision: dec.revision,
        printId: rec.printId,
        slotKey: meta.slotKey,
        outcome: "applied",
        reason: `Applied ${dec.actionType} (${dec.evidence})`,
      });
      if (dec.actionType === "interpret_cost_code12" && meta.slotKey) {
        resolvedFindingCodesBySlot.add(`${meta.slotKey}:attack_cost_code12`);
      }
      if (dec.actionType === "supplement_base_field") {
        resolvedFindingCodesBySlot.add(`print:${dec.precondition.fieldPath}`);
      }
    }
  }

  // Compute dataAvailability verdict for this print (Spec 13 §4.1)
  const availabilityBlockers: string[] = [];
  for (const f of findings) {
    if (f.severity !== "blocking_print" && f.severity !== "blocking_batch") continue;
    const slotResolutionKey = f.slotKey ? `${f.slotKey}:${f.code}` : `print:${f.fieldPath}`;
    if (resolvedFindingCodesBySlot.has(slotResolutionKey)) continue;
    availabilityBlockers.push(`${f.code}@${f.slotKey ?? f.fieldPath}`);
  }

  const dataAvailability =
    availabilityBlockers.length === 0 ? "ready_for_authoring" : "review_or_reject_only";

  const d = rec.parsedDetail ?? {};
  const l = rec.parsedList ?? {};

  return {
    printId: rec.printId,
    rawName: cleaned.rawName,
    looseName: cleaned.looseName,
    yorenCode: rec.row.yoren_code,
    commodityCode: rec.row.commodity_code,
    collectionNumber: typeof d["collectionNumber"] === "string" ? d["collectionNumber"] : null,
    nameSamePokemonId:
      l["nameSamePokemonId"] !== undefined && l["nameSamePokemonId"] !== null
        ? String(l["nameSamePokemonId"])
        : d["nameSamePokemonId"] !== undefined && d["nameSamePokemonId"] !== null
          ? String(d["nameSamePokemonId"])
          : null,
    baseFacts: cleaned.baseFacts,
    rawSlots: cleaned.rawSlots,
    ...(cleaned.trainer ? { trainer: cleaned.trainer } : {}),
    grantedPowers: cleaned.grantedPowers,
    ruleSignals: cleaned.ruleSignals,
    findings,
    decisionApplications: applications,
    dataAvailability,
    availabilityBlockers,
    displayMetadata: {
      imageUrl: rec.row.image_url,
      cdnImageUrl: rec.row.cdn_image_url,
      localImagePath: rec.row.local_image_path,
      updatedAt: rec.row.updated_at,
    },
  };
}

/**
 * Deduplicate granular Findings into ReviewIssues WITHOUT collapsing distinct slots on one print
 * (e.g., print 507 two missing-cost slots) or two distinct reasons on one slot (e.g., print 2752 E3010, P27).
 */
export function buildReviewIssues(archives: readonly NormalizedPrintArchive[]): ReviewIssue[] {
  const byIssueKey = new Map<
    string,
    {
      proposition: string;
      code: string;
      printIds: Set<number>;
      slotKeys: Set<string>;
      findingKeys: Set<string>;
      status: ReviewIssue["status"];
    }
  >();

  for (const arch of archives) {
    for (const f of arch.findings) {
      // Unique key preserves (printId, slotKey, code) so neither distinct slots nor distinct reasons collapse!
      const issueKey = `${f.code}::${f.slotKey ?? `print:${f.printId}`}`;
      let entry = byIssueKey.get(issueKey);
      if (!entry) {
        entry = {
          proposition: `${f.code} on ${f.slotKey ?? `print ${f.printId}`}`,
          code: f.code,
          printIds: new Set(),
          slotKeys: new Set(),
          findingKeys: new Set(),
          status: "open",
        };
        byIssueKey.set(issueKey, entry);
      }
      entry.printIds.add(f.printId);
      if (f.slotKey) entry.slotKeys.add(f.slotKey);
      entry.findingKeys.add(f.findingKey);
    }

    // Mark issues resolved by applied decisions
    for (const app of arch.decisionApplications) {
      if (app.outcome === "applied" && app.slotKey) {
        const key = `attack_cost_code12::${app.slotKey}`;
        const entry = byIssueKey.get(key);
        if (entry) entry.status = "resolved_by_decision";
      }
    }
  }

  return [...byIssueKey.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([issueKey, v]) => ({
      issueKey,
      proposition: v.proposition,
      code: v.code,
      memberPrintIds: [...v.printIds].sort((a, b) => a - b),
      memberSlotKeys: [...v.slotKeys].sort(),
      findingKeys: [...v.findingKeys].sort(),
      status: v.status,
    }));
}
