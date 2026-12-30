import { normalizePackageV2ToV3 } from "./legacy-v2.js";

type Row = Record<string, unknown>;
const oldId = (id: unknown) =>
  typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? "cn:" + id : null;
const mapRows = (value: unknown, fn: (row: Row) => Row): unknown =>
  Array.isArray(value)
    ? value.map((row: unknown) =>
        row !== null && typeof row === "object" && !Array.isArray(row) ? fn(row as Row) : row,
      )
    : value;
const printRow = (row: Row) => ({ ...row, printId: oldId(row.printId) });

// Preserve all fields, including unknown own keys, for the strict V4 reader.
// The original UTF-8 bytes are checked before this narrow read-only bridge.
export function normalizePrintsV4(raw: Row): Row {
  return {
    ...raw,
    schemaVersion: 4,
    prints: mapRows(raw.prints, printRow),
    formats: mapRows(raw.formats, (f) => ({
      ...f,
      playablePrintIds: Array.isArray(f.playablePrintIds)
        ? f.playablePrintIds.map(oldId)
        : f.playablePrintIds,
    })),
    presets: mapRows(raw.presets, (p) => ({ ...p, cards: mapRows(p.cards, printRow) })),
  };
}
export function normalizeHistoricalPackage(raw: Row): Row {
  if (raw.schemaVersion !== 2 && raw.schemaVersion !== 3) throw Error("Not a historical package");
  return normalizePrintsV4(raw.schemaVersion === 2 ? normalizePackageV2ToV3(raw) : raw);
}
