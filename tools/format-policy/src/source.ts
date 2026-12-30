import type { ConfirmedSource } from "@open-poke-dojo/card-import";
import type { PrintFacts } from "./model.js";

// The frozen, pre-Silver CN receipt addresses SQLite rows with safe positive integer keys.
import { toCnSourceRow as sourceRowId } from "@open-poke-dojo/cards/print-id";
export { sourceRowId };
// This source cannot attest release, official reprint equivalence or exhaustive abilities.
// Do not turn missing source marks into an observation of an unmarked physical card.
export function factsFromConfirmedSource(source: ConfirmedSource, printId: string): PrintFacts {
  return factsFromRead(source, source.readPrint(sourceRowId(printId)));
}
export function factsFromRead(
  source: ConfirmedSource,
  { archive, lineage }: ReturnType<ConfirmedSource["readPrint"]>,
): PrintFacts {
  const printId = archive.printId;
  const { dataset, sourceSystem, region, language } = source.receipt.scope;
  const revision = source.receipt.manifestSha256;
  const pin = {
    key: JSON.stringify([sourceSystem, dataset, region, language, "cn:" + printId]),
    revision,
    region,
    language,
    evidence: [
      {
        uri: "urn:opd:confirmed-source:" + source.receipt.batchId,
        revision,
        locator: "print:" + printId,
      },
    ],
  };
  if (lineage.detached) return pin;
  const abilities = [
    ...new Set(
      archive.rawSlots
        .filter(
          (s) =>
            (s.kind === "F" || (s.kind === "V" && s.powerForm === "feature")) &&
            s.rawName?.trim() &&
            s.rawName === s.rawName.trim(),
        )
        .map((s) => s.rawName!),
    ),
  ].sort();
  return {
    ...pin,
    ...(archive.rawName.trim() ? { name: archive.rawName } : {}),
    ...(archive.commodityCode?.trim() ? { product: archive.commodityCode } : {}),
    ...(archive.collectionNumber?.trim() ? { number: archive.collectionNumber } : {}),
    ...(archive.baseFacts.regulationMarkText &&
    /^[A-Z]$/u.test(archive.baseFacts.regulationMarkText)
      ? { mark: archive.baseFacts.regulationMarkText }
      : {}),
    ...(abilities.length ? { abilities: { observed: abilities, complete: false } } : {}),
  };
}
