import type { ConfirmedSource } from "@open-poke-dojo/card-import";

type Archive = ReturnType<ConfirmedSource["readArchive"]>;
function label(value: string | null, id: number) {
  const text = value?.trim() || null;
  if (text && (text.length > 256 || !text.isWellFormed()))
    throw Error("Invalid public label for print " + id);
  return text;
}

// An allow-list, never a spread: this artifact is public discovery data, with
// no raw card text, evidence, URLs, local paths, inferred identities or rules.
function metadata(a: Archive) {
  const name = label(a.rawName, a.printId);
  if (!name) throw Error("Invalid public name for print " + a.printId);
  const { printedCategory: category, attributeCode: attribute } = a.baseFacts;
  if (
    !["pokemon", "trainer", "energy", "unknown"].includes(category) ||
    (attribute !== null && (!Number.isInteger(attribute) || attribute < 1 || attribute > 11))
  )
    throw Error("Invalid public facet for print " + a.printId);
  return {
    printId: "cn:" + a.printId,
    name,
    category,
    attribute,
    setCode: label(a.commodityCode, a.printId),
    collectorNumber: label(a.collectionNumber, a.printId),
    mark: label(a.baseFacts.regulationMarkText, a.printId),
  };
}

export function projectBrowseIndex(source: ConfirmedSource) {
  const { scope, sourceSnapshotId } = source.receipt;
  if (
    scope.sourceSystem !== "wishlab-sqlite" ||
    scope.dataset !== "cards" ||
    scope.region !== "CN" ||
    scope.language !== "zh-CN" ||
    scope.scopeKind !== "full_snapshot" ||
    !scope.completeCredential
  )
    throw Error("Expected a confirmed complete CN/zh-CN cards snapshot");

  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/u.test(sourceSnapshotId))
    throw Error("Invalid confirmed snapshot identifier");
  const ids = source.printIds.toSorted((a, b) => a - b);
  if (!ids.length || ids.length > 100_000 || ids.length !== source.catalog.totalPrints)
    throw Error("Incomplete confirmed print set");
  const prints = ids.map((id, n) => {
    if (!Number.isSafeInteger(id) || id < 1 || id === ids[n - 1])
      throw Error("Invalid confirmed print set");
    const a = source.readArchive(id);
    if (a.printId !== id) throw Error("Mismatched confirmed print");
    // Keep review_or_reject_only prints visible. Only a separate reviewed
    // content provider can admit an identity in a playable format.
    return metadata(a);
  });
  return { schemaVersion: 2 as const, sourceSnapshotId, prints };
}
