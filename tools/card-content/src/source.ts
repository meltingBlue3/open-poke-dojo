import type { z } from "zod";
import { readConfirmedSource, type ConfirmedSource } from "@open-poke-dojo/card-import";
import {
  canonicalBytes,
  confirmedCatalogNamespace,
  SourcePrintSchema,
  verifyStarterWording,
  type Ledger,
  type SourcePrint,
} from "@open-poke-dojo/cards";
import { sha256 } from "./hash.js";

export interface SourcePin {
  kind: "confirmed";
  store: string;
  confirmedBatchId: string;
  expectedManifestSha256: string;
}
type Print = ReturnType<ConfirmedSource["readPrint"]>;

function adopt({ archive: a, lineage }: Print): SourcePrint {
  const fail = (reason: string): never => {
    throw Error("UNSUPPORTED_SEMANTIC: " + a.printId + " " + reason);
  };
  if (a.dataAvailability !== "ready_for_authoring" || a.availabilityBlockers.length)
    return fail(a.dataAvailability);
  const raw = a.rawSlots[0],
    slot = lineage.slots[0],
    f = a.baseFacts;
  if (
    a.rawSlots.length !== 1 ||
    lineage.slots.length !== 1 ||
    !raw ||
    !slot ||
    !slot.memberId ||
    slot.slotKey !== raw.slotKey ||
    slot.originalOrder !== raw.originalOrder ||
    slot.sourceFieldPath !== raw.sourceFieldPath ||
    raw.disposition ||
    lineage.detached ||
    lineage.grants.length ||
    lineage.ruleSignals.length ||
    f.currentRoleClues.length ||
    a.decisionApplications.length
  )
    return fail("requires one exact, uncorrected native slot");
  let facts: z.input<typeof SourcePrintSchema>["facts"];
  if (
    raw.kind === "D" &&
    f.printedCategory === "pokemon" &&
    raw.textlessSubtype === "numeric_with_cost" &&
    raw.cost?.parseComplete &&
    raw.damage?.kind === "number" &&
    raw.damage.baseValue &&
    raw.rawName &&
    f.evolveText === "基础" &&
    f.hp &&
    f.attributeCode &&
    f.retreatCost !== null &&
    f.resistancePairStatus === "both_empty" &&
    lineage.segments.length === 0
  ) {
    const weakness =
      f.weaknessPairStatus === "both_empty"
        ? null
        : f.weaknessPairStatus === "complete" && f.weaknessFormula === "×2"
          ? { attribute: Number(f.weaknessType), factor: 2 as const }
          : fail("weakness");
    facts = {
      kind: "basic_attack",
      hp: f.hp,
      attribute: f.attributeCode,
      weakness,
      resistance: null,
      retreat: f.retreatCost,
      attackName: raw.rawName,
      cost: [...raw.cost.knownCodes],
      damage: raw.damage.baseValue,
    };
  } else if (raw.kind === "B" && f.printedCategory === "energy" && f.attributeCode) {
    facts = { kind: "basic_energy", attribute: f.attributeCode };
  } else if (
    raw.kind === "T" &&
    f.printedCategory === "trainer" &&
    a.trainer?.adoptedSubtype === "item" &&
    a.trainer.hasStandardSentence &&
    !a.trainer.missingProprietaryBody
  ) {
    // This is the only reviewed item wording in starter.v1. The author must
    // still bind the exact raw text (including its general sentence) by digest.
    facts = { kind: "discard_search", subtype: "item", text: a.trainer.proprietaryText };
  } else return fail(slot.slotKey + " " + slot.memberId);
  const source = SourcePrintSchema.parse({
    printId: a.printId,
    name: a.rawName,
    slotKey: slot.slotKey,
    sourceFieldPath: slot.sourceFieldPath,
    memberId: slot.memberId,
    originalOrder: slot.originalOrder,
    rawText: raw.rawText,
    facts,
  });
  verifyStarterWording(source, "confirmed", sha256);
  return source;
}

function open(pin: SourcePin) {
  return readConfirmedSource(pin.store, pin.confirmedBatchId, pin.expectedManifestSha256);
}
export function inspectSource(pin: SourcePin, ids: number[]) {
  if (
    !ids.length ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !Number.isSafeInteger(id) || id <= 0)
  )
    throw Error("Explicit unique positive print IDs required");
  const batch = open(pin);
  const prints = ids.map((printId) => {
    const data = batch.readPrint(printId);
    const { archive, lineage } = data;
    const out = {
      printId,
      name: archive.rawName,
      availability: archive.dataAvailability,
      blockers: archive.availabilityBlockers,
      detached: lineage.detached,
      fields: lineage.fields,
      missing: lineage.missing,
      slots: lineage.slots,
      segments: lineage.segments,
      corrections: lineage.corrections,
      baseFacts: archive.baseFacts,
    };
    try {
      const source = adopt(data);
      return { ...out, source, sourceRecordSha256: sha256(canonicalBytes(source)) };
    } catch (error) {
      return {
        ...out,
        sourceRecordSha256: null,
        reason: error instanceof Error ? error.message : "unsupported source",
      };
    }
  });
  const { totalPrints, totalRawNames, totalSlotRefs } = batch.catalog;
  return {
    receipt: batch.receipt,
    verdicts: batch.manifest.verdicts,
    totalPrints,
    totalRawNames,
    totalSlotRefs,
    prints,
  };
}

export function confirmedRecords(pin: SourcePin, ids: number[]) {
  const batch = open(pin);
  const { receipt: r, manifest } = batch;
  const { sourceSystem, dataset, effectiveAt } = r.scope;
  const catalogNamespace = confirmedCatalogNamespace(sourceSystem, dataset, sha256);
  const origin: Ledger["origin"] = {
    kind: "confirmed",
    catalogNamespace,
    handoffId: r.handoffId,
    sourceBatchId: r.batchId,
    materialBatchId: r.materialBatchId,
    manifestSha256: r.manifestSha256,
    sourceSnapshotId: r.sourceSnapshotId,
  };
  const confirmation: Ledger["confirmation"] = {
    sourceSystem,
    dataset,
    effectiveAt,
    reviewer: r.reviewer,
    reason: r.reason,
    predecessorBatchId: r.predecessorBatchId,
    restoredBatchId: r.restoredBatchId ?? null,
    receiptSha256: batch.receiptSha256,
    materials: manifest.materials!,
  };
  return {
    prints: ids.map((id) => adopt(batch.readPrint(id))),
    origin,
    confirmation,
    region: manifest.region,
    language: manifest.language,
  };
}
