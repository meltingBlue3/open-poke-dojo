import type { FrozenRawRecord, RawCardRow } from "./types.js";
const KNOWN_LIST_KEYS = new Set([
  "id",
  "name",
  "cardType",
  "commodityCode",
  "yorenCode",
  "nameSamePokemonId",
  "pokemonType",
  "specialCard",
  "energyType",
  "imgUrl",
  "cdnImgUrl",
]);

const KNOWN_DETAIL_KEYS = new Set([
  "id",
  "cardName",
  "cardType",
  "cardTypeText",
  "yorenCode",
  "commodityCode",
  "collectionNumber",
  "commodityList",
  "commodityCodeImgUrl",
  "imgUrl",
  "cdnImgUrl",
  "rarity",
  "rarityText",
  "illustratorName",
  "collectionFlag",
  "anniversaryCode",
  "regulationMark",
  "regulationMarkText",
  "pokemonCategory",
  "pokedexCode",
  "pokedexText",
  "height",
  "weight",
  "pokemonType",
  "specialCard",
  "evolveText",
  "hp",
  "attribute",
  "retreatCost",
  "weaknessType",
  "weaknessFormula",
  "resistanceType",
  "resistanceFormula",
  "abilityItemList",
  "cardFeatureItemList",
  "featureFlag",
  "skills",
  "trainerType",
  "trainerTypeText",
  "energyType",
  "energyTypeText",
  "ruleText",
  "nameSamePokemonId",
]);
// JSON.parse has already checked syntax. Only object braces and strings matter:
// a string followed by a colon is a key in the innermost object.
function duplicateKey(raw: string): string | null {
  const objects: Set<string>[] = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === "{") objects.push(new Set());
    else if (raw[i] === "}") objects.pop();
    else if (raw[i] === '"') {
      const start = i;
      let escaped = false;
      while (raw[++i] !== '"') {
        if (raw[i] === "\\") {
          escaped = true;
          i++;
        }
      }
      let end = i + 1;
      while (end < raw.length && /\s/u.test(raw[end]!)) end++;
      if (raw[end] !== ":") continue;
      const key = escaped
        ? (JSON.parse(raw.slice(start, i + 1)) as string)
        : raw.slice(start + 1, i);
      const keys = objects.at(-1)!;
      if (keys.has(key)) return "duplicate_json_key " + JSON.stringify(key) + " at offset " + start;
      keys.add(key);
    }
  }
  return null;
}
function parseJsonObject(raw: string | null): {
  readonly obj: Record<string, unknown> | null;
  readonly error: string | null;
} {
  if (raw === null) return { obj: null, error: null };
  try {
    if (typeof raw !== "string") return { obj: null, error: "expected JSON text" };
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { obj: null, error: "JSON top-level value is not an object" };
    }
    const error = duplicateKey(raw);
    return error ? { obj: null, error } : { obj: parsed as Record<string, unknown>, error: null };
  } catch (err) {
    return { obj: null, error: err instanceof Error ? err.message : String(err) };
  }
}
/** Only used on newly owned, acyclic snapshot/evidence data. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
const validText = (v: unknown) => typeof v === "string" && v.trim().length > 0;
function inspectIdentity(
  row: RawCardRow,
  l: Record<string, unknown> | null,
  d: Record<string, unknown> | null,
  crossIssues: string[],
  unknownKeys: string[],
) {
  if (![row.name, row.card_type, row.yoren_code, row.commodity_code].every(validText))
    crossIssues.push("missing_table_identity");
  for (const [payload, location, nameKey, known] of [
    [l, "list", "name", KNOWN_LIST_KEYS],
    [d, "detail", "cardName", KNOWN_DETAIL_KEYS],
  ] as const) {
    if (!payload) continue;
    for (const key of Object.keys(payload))
      if (!known.has(key)) unknownKeys.push(location + "." + key);
    for (const [key, expected] of [
      ["id", row.id],
      [nameKey, row.name],
      ["cardType", row.card_type],
      ["commodityCode", row.commodity_code],
      ["yorenCode", row.yoren_code],
    ] as const) {
      const actual = payload[key];
      if (key === "id" ? !Number.isSafeInteger(actual) : !validText(actual))
        crossIssues.push("missing_or_invalid_identity: " + location + "." + key);
      else if (actual !== expected)
        crossIssues.push(
          (key === nameKey ? "name" : key) +
            "_mismatch: table=" +
            JSON.stringify(expected) +
            " vs " +
            location +
            "=" +
            JSON.stringify(actual),
        );
    }
  }
}
function inspectSharedFields(
  l: Record<string, unknown> | null,
  d: Record<string, unknown> | null,
  crossIssues: string[],
) {
  if (l && d) {
    for (const shared of ["pokemonType", "specialCard", "energyType"]) {
      if (shared in l && shared in d && l[shared] !== d[shared])
        crossIssues.push(
          "list_detail_mismatch_" +
            shared +
            ": list=" +
            JSON.stringify(l[shared]) +
            " vs detail=" +
            JSON.stringify(d[shared]),
        );
    }
  }
}
export function freezeRawRecord(row: RawCardRow): FrozenRawRecord {
  const listParsed = parseJsonObject(row.list_json);
  const detailParsed = parseJsonObject(row.detail_json);
  const crossIssues: string[] = [];
  const unknownKeys: string[] = [];

  if (listParsed.error) crossIssues.push(`list_json_parse_error: ${listParsed.error}`);
  if (detailParsed.error) crossIssues.push(`detail_json_parse_error: ${detailParsed.error}`);
  if (row.detail_json === null) crossIssues.push("detail_json_missing");

  const l = listParsed.obj;
  const d = detailParsed.obj;
  inspectIdentity(row, l, d, crossIssues, unknownKeys);
  inspectSharedFields(l, d, crossIssues);
  const rec: FrozenRawRecord = {
    printId: row.id,
    row,
    parsedList: l,
    parsedDetail: d,
    listParseError: listParsed.error,
    detailParseError: detailParsed.error,
    crossLocationIssues: crossIssues,
    unknownKeys,
  };
  deepFreeze(rec);
  return rec;
}
