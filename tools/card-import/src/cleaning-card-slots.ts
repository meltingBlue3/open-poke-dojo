import { extractGrant } from "./grants.js";
import { isWholeFieldSentinel, normalizeLoose } from "./text.js";
import { classifyAndSegmentTrainer } from "./trainer.js";
import type { CleaningContext } from "./cleaning-context.js";
import type { TrainerClassificationResult } from "./types.js";
function extractTrainerGrants(
  { printId, block, grantedPowers }: CleaningContext,
  trainer: TrainerClassificationResult,
  slotKey: string,
) {
  if (trainer.adoptedSubtype === "pokemon_tool" && trainer.conflicts.length === 0) {
    for (const segment of trainer.segments) {
      if (segment.role !== "proprietary_body") continue;
      const grant = extractGrant(printId, segment);
      if (!grant) {
        if (
          /可以使用(?:这个(?:【VSTAR】|VSTAR)力量|这张卡牌上的(?:GX)?招式)/u.test(segment.rawText)
        )
          block("detail.ruleText", "unrecognized_grant", segment, slotKey);
        continue;
      }
      grantedPowers.push(grant);
      const expected = grant.powerKind.startsWith("vstar")
        ? "vstar"
        : grant.powerKind === "gx_attack"
          ? "gx"
          : null;
      if (
        !grant.name ||
        !grant.effect ||
        grant.sharedLimit !== expected ||
        (!grant.symbols && grant.powerKind !== "vstar_feature")
      )
        block("detail.ruleText", "incomplete_grant", segment, slotKey);
    }
  }
}
export function cleanTrainer(ctx: CleaningContext): TrainerClassificationResult | undefined {
  const { d, rawName, printedCategory, printId, pushFinding, rawSlots } = ctx;
  // 4) Trainer main body + embedded granted VSTAR powers (e.g., 11000 森林封印石)
  let trainer: TrainerClassificationResult | undefined;
  if (printedCategory === "trainer") {
    const rawRuleText = typeof d["ruleText"] === "string" ? d["ruleText"] : null;
    const rawTrainerCode = typeof d["trainerType"] === "string" ? d["trainerType"] : null;
    const rawTrainerLabel = typeof d["trainerTypeText"] === "string" ? d["trainerTypeText"] : null;

    trainer = classifyAndSegmentTrainer(rawRuleText, rawTrainerCode, rawTrainerLabel);
    const slotKey = `${printId}:T:1`;

    if (trainer.adoptedSubtype === "unclassified") {
      pushFinding(
        slotKey,
        "detail.trainerType",
        "trainer_unclassified",
        "blocking_print",
        `Trainer print ${printId} ('${rawName}') could not be classified (code=${String(rawTrainerCode)})`,
        { trainerType: rawTrainerCode, trainerTypeText: rawTrainerLabel },
      );
    }
    if (trainer.missingProprietaryBody || isWholeFieldSentinel(trainer.cleanBodyKey)) {
      pushFinding(
        slotKey,
        "detail.ruleText",
        "trainer_missing_proprietary_body",
        "blocking_print",
        `Trainer print ${printId} ('${rawName}') has no proprietary effect body after stripping boilerplate`,
        rawRuleText,
      );
    }
    if (trainer.conflicts.length) {
      pushFinding(
        slotKey,
        "detail.ruleText",
        "trainer_classification_conflict",
        "blocking_print",
        trainer.conflicts.join("; "),
        rawRuleText,
      );
    }
    extractTrainerGrants(ctx, trainer, slotKey);
    rawSlots.push({
      slotKey,
      printId,
      kind: "T",
      originalOrder: 1,
      sourceFieldPath: "detail.ruleText",
      rawName,
      rawText: rawRuleText,
      catalogSignature: JSON.stringify(["T", rawName, trainer.legacyBodyKey]),
      cleanCatalogSignature: JSON.stringify(["T", rawName, trainer.cleanBodyKey]),
    });
  }
  return trainer;
}
export function cleanEnergy(
  { d, printedCategory, printId, rawName, rawSlots }: CleaningContext,
  isBasicEnergy: boolean,
): void {
  // 5) Energy main body (Basic Energy B vs Special Energy N)
  if (printedCategory === "energy") {
    const rawRuleText = typeof d["ruleText"] === "string" ? d["ruleText"] : null;
    if (isBasicEnergy) {
      rawSlots.push({
        slotKey: `${printId}:B:1`,
        printId,
        kind: "B",
        originalOrder: 1,
        sourceFieldPath: "detail.energyType",
        rawName,
        rawText: rawRuleText,
        catalogSignature: JSON.stringify(["B", rawName]),
      });
    } else {
      const normBody = normalizeLoose((rawRuleText ?? "").replaceAll("|", ""));
      rawSlots.push({
        slotKey: `${printId}:N:1`,
        printId,
        kind: "N",
        originalOrder: 1,
        sourceFieldPath: "detail.ruleText",
        rawName,
        rawText: rawRuleText,
        catalogSignature: JSON.stringify(["N", rawName, rawRuleText ?? ""]),
        cleanCatalogSignature: JSON.stringify(["N", rawName, normBody]),
      });
    }
  }
}
