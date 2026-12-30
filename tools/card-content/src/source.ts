import { isCardPrintId, toCnSourceRow as frozenRowId } from "@open-poke-dojo/cards/print-id";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
export interface SourcePin {
  kind: "confirmed";
  store: string;
  confirmedBatchId: string;
  expectedManifestSha256: string;
}

function open(pin: SourcePin) {
  return readConfirmedSource(pin.store, pin.confirmedBatchId, pin.expectedManifestSha256);
}
export function inspectSource(pin: SourcePin, ids: string[]) {
  if (!ids.length || new Set(ids).size !== ids.length || ids.some((id) => !isCardPrintId(id)))
    throw Error("Explicit unique canonical print IDs required");
  const batch = open(pin);
  const prints = ids.map((printId) => {
    const data = batch.readPrint(frozenRowId(printId));
    const { archive, lineage } = data;
    const out = {
      printId,
      name: archive.rawName,
      yorenCode: archive.yorenCode,
      commodityCode: archive.commodityCode,
      collectionNumber: archive.collectionNumber,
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
    return {
      ...out,
      rawSlots: archive.rawSlots,
      trainer: archive.trainer,
      grants: lineage.grants,
      ruleSignals: lineage.ruleSignals,
    };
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

export { frozenRowId };
