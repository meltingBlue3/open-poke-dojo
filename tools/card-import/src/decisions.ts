import { z } from "zod";
import { sha256Hex } from "./snapshot.js";
import { CLEANING_RULES_VERSION } from "./types.js";
import { isDeepStrictEqual } from "node:util";
import type { CleanedPrintIntermediate } from "./cleaning.js";
import type {
  CorrectionDecision,
  DecisionApplication,
  FrozenRawRecord,
  NormalizedPrintArchive,
  ReviewIssue,
} from "./types.js";

const evolutionHeader = {
  decisionId: "dec-t0511-grant-22164",
  revision: 1,
  status: "approved",
  actionType: "confirm_granted_attack",
  scope: {
    sourceSystem: "wishlab-sqlite",
    dataset: "cards",
    region: "CN",
    language: "zh-CN",
    printIds: [22164],
    slotOrder: 1,
    effectiveFrom: "2026-12-01T00:00:00Z",
    effectiveTo: null,
  },
  precondition: {
    fieldPath: "detail.ruleText",
    expectedCardType: "2",
    identities: {
      22164: {
        name: "招式学习器 进化",
        yorenCode: "Y1347",
        commodityCode: "CSVH6aC",
        collectionNumber: "017/023",
      },
    },
    expectedRawValue:
      "身上放有这张卡牌的宝可梦，可以使用这张卡牌上的招式。[需要满足使用招式所需能量。]\n放于宝可梦身上的这张卡牌，将在自己的回合结束时被放于弃牌区。|选择自己最多2只备战宝可梦，从自己牌库中选择从该宝可梦进化而来的卡牌各1张，各放于其身上进行进化。并重洗牌库。|在自己的回合可以将任意张宝可梦道具卡，放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。",
  },
  adoptedValue: { name: "进化", cost: [11] as const },
  evidence:
    "同一 Y1347 的另外 10 个简中印刷（含 14776、20832）均保留「● 进化」。核定为 1 个无色能量，原始缺失范围保持为空。",
} satisfies CorrectionDecision;

const insurance = {
  name: "打空保险",
  commodityCode: "CSVH1C",
  collectionNumber: "049/059",
  yorenCode: "Y876",
  ruleText:
    "宝可梦道具可以附着在自己的宝可梦身上。每只宝可梦身上只可以附着1张宝可梦道具，并保持附加状态。\n当身上放有这张卡牌的宝可梦使用招式时，因招式的伤害或效果自己抛掷硬币而出现反面的话，则在自己的回合结束时，从自己的牌库上方抽取3张卡牌。\n\n在自己的回合可以使用任意张物品卡。",
};
const expShare = {
  name: "学习装置",
  commodityCode: "CSVH1C",
  collectionNumber: "048/059",
  yorenCode: "Y37",
  ruleText:
    "每当自己的战斗宝可梦，受到对手宝可梦的招式的伤害而【昏厥】时，可选择该战斗宝可梦身上附着的1张基本能量，转附于身上放有这张卡牌的宝可梦身上。\n\n在自己的回合可以将任意张宝可梦道具卡，放于自己的宝可梦身上。每只宝可梦身上只可以放1张宝可梦道具卡，并保持附加状态。",
};
const gx = (commodityCode: string, collectionNumber: string) => ({
  name: "玛夏多&怪力GX",
  yorenCode: "Y278",
  commodityCode,
  collectionNumber,
});

/**
 * Corrections require an exact print and source precondition. Never treat an
 * absent energy field as a free attack by default.
 */
export const DEFAULT_AUDITED_DECISIONS: readonly CorrectionDecision[] = [
  {
    decisionId: "dec-historical-tool-reclass-12401-12405",
    revision: 1,
    status: "approved",
    actionType: "reclassify_trainer_subtype",
    scope: {
      region: "CN",
      sourceSystem: "wishlab-sqlite",
      dataset: "cards",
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
      identities: { 12401: expShare, 12402: insurance, 12404: expShare, 12405: insurance },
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
      sourceSystem: "wishlab-sqlite",
      dataset: "cards",
      language: "zh-CN",
      slotOrder: 3,
      printIds: [1716, 1938, 2800, 2890, 2891],
      effectiveFrom: "2026-01-01T00:00:00Z",
      effectiveTo: null,
    },
    precondition: {
      expectedCardName: "玛夏多&怪力GX",
      identities: {
        1716: gx("CSM2DC", "131/342"),
        1938: gx("CSM2DC", "353/342"),
        2800: gx("CSM2bC", "080/150"),
        2890: gx("CSM2bC", "170/150"),
        2891: gx("CSM2bC", "171/150"),
      },
      expectedAttack: {
        abilityName: "绝顶雄风GX",
        abilityDamage: "200",
        abilityText:
          "如果追加附有1个能量的话，则在下一个对手的回合，这只宝可梦受到招式的伤害而【昏厥】时，这只宝可梦不会【昏厥】，而会以剩余「10」点HP的状态留在场上。[对战中，己方的GX招式只能使用1次。]",
      },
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
  {
    decisionId: "dec-e0737-zero-cost-19600",
    revision: 1,
    status: "approved",
    actionType: "confirm_zero_cost",
    scope: {
      region: "CN",
      sourceSystem: "wishlab-sqlite",
      dataset: "cards",
      language: "zh-CN",
      printIds: [19600],
      slotOrder: 1,
      effectiveFrom: "2026-12-01T00:00:00Z",
      effectiveTo: null,
    },
    precondition: {
      expectedCardType: "1",
      fieldPath: "abilityCost",
      expectedRawValue: null,
      expectedMissingness: "missing_key",
      identities: {
        19600: {
          name: "含羞苞",
          yorenCode: "P0406",
          commodityCode: "CSV9.5C",
          collectionNumber: "004/208",
        },
      },
      expectedAttack: {
        abilityName: "痒痒花粉",
        abilityDamage: "10",
        abilityText: "在下一个对手的回合，对手无法从手牌使出物品。",
      },
    },
    adoptedValue: [],
    evidence:
      "简中官方对战方式明确列举含羞苞的痒痒花粉无需能量 https://www.pokemon.cn/tcg-rules-howtoplay?pageName=basic_rules05%2F",
  },
  evolutionHeader,
];

const instant = z.string().datetime({ offset: true });
function isWithinEffectiveWindow(effectiveAt: string, from: string, to: string | null): boolean {
  if (
    !instant.safeParse(effectiveAt).success ||
    !instant.safeParse(from).success ||
    (to !== null && !instant.safeParse(to).success)
  )
    return false;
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

type Environment = {
  region: string;
  language: string;
  effectiveAt: string;
  sourceSystem?: string;
  dataset?: string;
};
export function decisionDigest(printId: number, decisions: readonly CorrectionDecision[]): string {
  return sha256Hex(JSON.stringify(decisions.filter((d) => d.scope.printIds.includes(printId))));
}

export function applyDecisionsToPrint(
  rec: FrozenRawRecord,
  cleaned: CleanedPrintIntermediate,
  decisions: readonly CorrectionDecision[],
  env: Environment,
): NormalizedPrintArchive {
  const { printId } = rec;
  const d = rec.parsedDetail ?? {};
  const l = rec.parsedList ?? {};
  const applications: DecisionApplication[] = [];
  const findings = [...cleaned.findings];
  const resolved = new Set<string>();
  let approvedTool = false;
  let grantedPowers = cleaned.grantedPowers;
  let trainer = cleaned.trainer;
  let baseFacts = cleaned.baseFacts;
  const block = (
    code: string,
    fieldPath: string,
    slotKey: string | null,
    message: string,
    rawValue: unknown,
  ) => {
    findings.push({
      findingKey: [printId, slotKey ?? "print", fieldPath, code, message].join(":"),
      printId,
      slotKey,
      fieldPath,
      code,
      severity: "blocking_print",
      message,
      rawValue,
    });
  };
  type Match = {
    dec: CorrectionDecision;
    slotKey: string | null;
    rawValue: unknown;
    fixed: boolean;
  };
  const groups = new Map<string, Match[]>();
  const record = (
    { dec, slotKey, rawValue }: Match,
    outcome: DecisionApplication["outcome"],
    reason: string,
  ) => {
    applications.push({
      decisionId: dec.decisionId,
      revision: dec.revision,
      printId,
      slotKey,
      fieldPath: dec.precondition.fieldPath,
      rawValue,
      outcome,
      reason,
      evidence: dec.evidence,
      ...(outcome === "applied" ? { adoptedValue: structuredClone(dec.adoptedValue) } : {}),
    });
  };
  for (const dec of decisions) {
    const { scope, precondition: p, actionType: action, adoptedValue } = dec;
    if (
      dec.status !== "approved" ||
      !scope.printIds.includes(printId) ||
      scope.region !== env.region ||
      scope.language !== env.language ||
      (scope.sourceSystem !== undefined && scope.sourceSystem !== env.sourceSystem) ||
      (scope.dataset !== undefined && scope.dataset !== (env.dataset ?? "cards"))
    )
      continue;
    const fp = p.fieldPath;
    const slot =
      fp === "abilityCost"
        ? cleaned.rawSlots.find((s) => s.kind === "E" && s.originalOrder === scope.slotOrder)
        : fp === "detail.trainerType" || action === "confirm_granted_attack"
          ? cleaned.rawSlots.find((s) => s.kind === "T")
          : undefined;
    const slotKey = slot?.slotKey ?? null;
    const rawValue =
      fp === "abilityCost"
        ? (slot?.cost?.raw ?? null)
        : fp.startsWith("detail.") && Object.hasOwn(d, fp.slice(7))
          ? d[fp.slice(7)]
          : null;
    const target: Match = { dec, slotKey, rawValue, fixed: false };
    if (!isWithinEffectiveWindow(env.effectiveAt, scope.effectiveFrom, scope.effectiveTo)) {
      record(target, "rejected_out_of_effective_window", "Outside approved interval");
      continue;
    }
    const identity = p.identities?.[printId];
    if (
      rec.crossLocationIssues.length ||
      !rec.parsedDetail ||
      !rec.parsedList ||
      (p.expectedCardName !== undefined && p.expectedCardName !== cleaned.rawName) ||
      (p.expectedCardType !== undefined && p.expectedCardType !== rec.row.card_type) ||
      (p.identities &&
        (!identity ||
          identity.name !== cleaned.rawName ||
          identity.yorenCode !== rec.row.yoren_code ||
          identity.commodityCode !== rec.row.commodity_code ||
          identity.collectionNumber !== d["collectionNumber"]))
    ) {
      record(target, "rejected_identity_mismatch", "Source or reviewed print identity mismatch");
      continue;
    }
    let supported = false;
    let matches = rawValue === p.expectedRawValue;
    switch (action) {
      case "confirm_granted_attack": {
        const grant = cleaned.grantedPowers[0];
        supported =
          isDeepStrictEqual(scope.printIds, evolutionHeader.scope.printIds) &&
          scope.slotOrder === 1 &&
          scope.sourceSystem === evolutionHeader.scope.sourceSystem &&
          scope.dataset === evolutionHeader.scope.dataset &&
          isDeepStrictEqual(p, evolutionHeader.precondition) &&
          isDeepStrictEqual(adoptedValue, evolutionHeader.adoptedValue);
        matches =
          matches &&
          slot?.originalOrder === scope.slotOrder &&
          trainer?.adoptedSubtype === "pokemon_tool" &&
          !trainer.conflicts.length &&
          cleaned.grantedPowers.length === 1 &&
          grant?.sourceSlotKey === slotKey &&
          grant.powerKind === "attack" &&
          !!grant.effect &&
          !grant.title &&
          !grant.name &&
          !grant.symbols &&
          findings.some((f) => f.slotKey === slotKey && f.code === "incomplete_grant");
        break;
      }
      case "confirm_zero_cost": {
        const attack = p.expectedAttack;
        supported =
          fp === "abilityCost" &&
          !!attack &&
          !!identity &&
          !!scope.slotOrder &&
          p.expectedCardType === "1" &&
          p.expectedRawValue === null &&
          p.expectedMissingness === "missing_key" &&
          isDeepStrictEqual(adoptedValue, []);
        matches =
          matches &&
          !!attack &&
          !!slot &&
          attack.abilityName === slot.rawName &&
          attack.abilityDamage === slot.damage?.raw &&
          attack.abilityText === slot.rawText &&
          slot.cost?.missingness === "missing_key";
        break;
      }
      case "interpret_cost_code12": {
        const attack = p.expectedAttack;
        supported =
          fp === "abilityCost" &&
          !!attack &&
          !!scope.slotOrder &&
          !!identity &&
          p.expectedRawValue === "6,6,11,12" &&
          isDeepStrictEqual(adoptedValue, DEFAULT_AUDITED_DECISIONS[1]!.adoptedValue);
        matches =
          matches &&
          !!attack &&
          !!slot &&
          attack.abilityName === slot.rawName &&
          attack.abilityText === slot.rawText &&
          attack.abilityDamage === slot.damage?.raw &&
          slot.cost?.hasCode12 === true;
        break;
      }
      case "reclassify_trainer_subtype": {
        supported =
          fp === "detail.trainerType" &&
          (scope.slotOrder === undefined || scope.slotOrder === slot?.originalOrder) &&
          adoptedValue === "pokemon_tool" &&
          !!identity?.ruleText &&
          p.expectedRawValue === "1" &&
          p.requireOldToolBoilerplate === true;
        target.fixed =
          rawValue === "4" &&
          trainer?.rawSubtype === "pokemon_tool" &&
          trainer.rawLabel === "宝可梦道具";
        matches =
          !!trainer &&
          trainer.conflicts.length === 0 &&
          identity?.ruleText === d["ruleText"] &&
          trainer.adoptedSubtype === "pokemon_tool" &&
          (target.fixed || (matches && trainer.rawLabel === "物品" && trainer.reclassifiedFromRaw));
        break;
      }
      case "supplement_base_field": {
        supported =
          fp === "detail.retreatCost" &&
          baseFacts.printedCategory === "pokemon" &&
          scope.slotOrder === undefined &&
          typeof adoptedValue === "number" &&
          Number.isSafeInteger(adoptedValue) &&
          adoptedValue >= 0;
        target.fixed = rawValue === adoptedValue && baseFacts.retreatCost === adoptedValue;
        matches =
          target.fixed ||
          (matches &&
            baseFacts.retreatCost === null &&
            (p.expectedMissingness ?? "missing_key") === baseFacts.retreatMissingness &&
            findings.some((f) => f.code === "missing_retreat_cost" && f.fieldPath === fp));
        break;
      }
      case "keep_raw_and_restrict":
        supported =
          fp.startsWith("detail.") &&
          scope.slotOrder === undefined &&
          Object.hasOwn(d, fp.slice(7));
        break;
    }
    if (
      !supported ||
      !dec.evidence.trim() ||
      !Number.isSafeInteger(dec.revision) ||
      dec.revision < 1
    ) {
      record(target, "rejected_forbidden_scope", "Unsupported action, evidence or target");
      block("decision_forbidden_scope", fp, slotKey, dec.decisionId, rawValue);
      continue;
    }
    if (!matches) {
      record(
        target,
        "invalidated_raw_changed",
        "Reviewed position, text or original value changed",
      );
      block("decision_invalidated_raw_changed", fp, slotKey, dec.decisionId, rawValue);
      continue;
    }
    const key = JSON.stringify([fp, slotKey]);
    const group = groups.get(key) ?? [];
    group.push(target);
    groups.set(key, group);
  }
  // Supersession is local to a fully matched target. Cycles are never tie breakers.
  for (const group of groups.values()) {
    const byId = new Map(group.map((m) => [m.dec.decisionId, m]));
    const superseded = new Set<string>();
    let conflict = byId.size !== group.length;
    for (const m of group) {
      const path = new Set<string>();
      let current: Match | undefined = m;
      while (current?.dec.supersedesDecisionId) {
        const id: string = current.dec.supersedesDecisionId;
        if (path.has(id)) {
          conflict = true;
          break;
        }
        path.add(id);
        superseded.add(id);
        current = byId.get(id);
      }
    }
    const active = group.filter((m) => !superseded.has(m.dec.decisionId));
    const first = active[0] ?? group[0]!;
    const { dec, slotKey } = first;
    const fp = dec.precondition.fieldPath;
    if (
      conflict ||
      active.some(
        (m) =>
          m.dec.actionType !== dec.actionType ||
          !isDeepStrictEqual(m.dec.adoptedValue, dec.adoptedValue),
      )
    ) {
      for (const m of group)
        record(m, "conflict_unresolved", "Incompatible decisions on same target");
      block(
        "decision_conflict_unresolved",
        fp,
        slotKey,
        "Incompatible decisions",
        group.map((m) => m.dec.decisionId),
      );
      continue;
    }
    for (const m of group) {
      if (superseded.has(m.dec.decisionId))
        record(m, "superseded", "Replaced by matching approved decision");
      else if (m.fixed)
        record(m, "not_needed_upstream_fixed", "Source already provides approved value");
      else record(m, "applied", dec.actionType);
    }
    if (first.fixed) continue;
    if (dec.actionType === "reclassify_trainer_subtype") approvedTool = true;
    if (dec.actionType === "confirm_granted_attack")
      grantedPowers = grantedPowers.map((g) =>
        g.sourceSlotKey === slotKey
          ? { ...g, adoptedAttack: structuredClone(evolutionHeader.adoptedValue) }
          : g,
      );
    if (dec.actionType === "keep_raw_and_restrict")
      block("decision_restriction", fp, slotKey, dec.decisionId, first.rawValue);
    if (dec.actionType === "supplement_base_field")
      baseFacts = { ...baseFacts, retreatCost: dec.adoptedValue as number };
    for (const f of findings) {
      if (f.slotKey !== slotKey) continue;
      if (
        (dec.actionType === "confirm_granted_attack" &&
          f.code === "incomplete_grant" &&
          f.fieldPath === fp) ||
        (dec.actionType === "confirm_zero_cost" && f.code === "attack_missing_cost") ||
        (dec.actionType === "interpret_cost_code12" && f.code === "attack_cost_code12") ||
        (dec.actionType === "supplement_base_field" &&
          f.code === "missing_retreat_cost" &&
          f.fieldPath === fp)
      )
        resolved.add(f.findingKey);
    }
  }
  if (trainer?.reclassifiedFromRaw && !approvedTool) {
    block(
      "trainer_reclassification_pending",
      "detail.trainerType",
      printId + ":T:1",
      "No applicable classification decision",
      trainer.rawCode,
    );
    trainer = { ...trainer, adoptedSubtype: "unclassified", reclassifiedFromRaw: false };
  }
  const availabilityBlockers = findings
    .filter(
      (f) =>
        (f.severity === "blocking_print" || f.severity === "blocking_batch") &&
        !resolved.has(f.findingKey),
    )
    .map((f) => f.code + "@" + (f.slotKey ?? f.fieldPath));
  const dataAvailability =
    availabilityBlockers.length === 0 ? "ready_for_authoring" : "review_or_reject_only";
  const decisionInputDigest = decisionDigest(printId, decisions);
  const reviewContext = sha256Hex(
    JSON.stringify([
      CLEANING_RULES_VERSION,
      env.sourceSystem,
      env.dataset,
      env.region,
      env.language,
      rec.row.name,
      rec.row.card_type,
      rec.row.commodity_code,
      rec.row.yoren_code,
      d["collectionNumber"],
      d["cardName"],
    ]),
  );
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
    baseFacts,
    decisionInputDigest,
    reviewContext,
    resolvedFindingKeys: [...resolved],
    rawSlots: cleaned.rawSlots,
    ...(trainer ? { trainer } : {}),
    grantedPowers: trainer && trainer.adoptedSubtype !== "pokemon_tool" ? [] : grantedPowers,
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
      const slot = arch.rawSlots.find((s) => s.slotKey === f.slotKey);
      const status = arch.resolvedFindingKeys.includes(f.findingKey)
        ? "resolved_by_decision"
        : "open";
      const evidence = sha256Hex(
        JSON.stringify([
          arch.reviewContext,
          slot,
          f.fieldPath,
          f.rawValue,
          f.message,
          status,
          arch.decisionApplications.filter(
            (app) =>
              app.slotKey === f.slotKey && (f.slotKey !== null || app.fieldPath === f.fieldPath),
          ),
        ]),
      );
      const issueKey = [f.code, f.slotKey ?? "print:" + f.printId, evidence].join("::");
      let entry = byIssueKey.get(issueKey);
      if (!entry) {
        entry = {
          proposition: `${f.code} on ${f.slotKey ?? `print ${f.printId}`}`,
          code: f.code,
          printIds: new Set(),
          slotKeys: new Set(),
          findingKeys: new Set(),
          status,
        };
        byIssueKey.set(issueKey, entry);
      }
      entry.printIds.add(f.printId);
      if (f.slotKey) entry.slotKeys.add(f.slotKey);
      entry.findingKeys.add(f.findingKey);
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
