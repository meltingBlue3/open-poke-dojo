import { z } from "zod";
import { SourceScopeSchema } from "./scope.js";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  FrozenRawRecord,
  FrozenSourceSnapshot,
  RawCardRow,
  SnapshotDigests,
  SourceScopeDeclaration,
} from "./types.js";

const PROJECTION_09_DETAIL_FIELDS = [
  "cardType",
  "pokemonType",
  "specialCard",
  "ruleText",
  "regulationMarkText",
  "abilityItemList",
  "cardFeatureItemList",
  "skills",
  "evolveText",
  "trainerTypeText",
  "pokemonCategory",
] as const;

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

export function sha256Hex(payload: string): string {
  return crypto.createHash("sha256").update(payload, "utf8").digest("hex");
}

const nullableText = z.string().nullable();
const sqliteRow = z
  .object({
    id: z.number().int().positive().safe(),
    name: nullableText,
    yoren_code: nullableText,
    card_type: nullableText,
    commodity_code: nullableText,
    image_url: nullableText,
    cdn_image_url: nullableText,
    list_json: z.string(),
    detail_json: nullableText,
    updated_at: nullableText,
    local_image_path: nullableText,
  })
  .strict();

/** Inspect the same read-only projection we consume, even when it has no rows. */
export function loadRowsFromSqliteReadOnly(sqlitePath: string): RawCardRow[] {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    db.exec("PRAGMA query_only = ON");
    const stmt = db.prepare("SELECT * FROM cards ORDER BY id ASC");
    const columns = stmt.columns().map((c) => c.name);
    const extra = columns.filter((k) => !Object.hasOwn(sqliteRow.shape, k));
    const missing = Object.keys(sqliteRow.shape).filter((k) => !columns.includes(k));
    if (extra.length || missing.length)
      throw new Error("cards_schema_mismatch: " + JSON.stringify({ extra, missing }));
    return stmt.all().map((row, index) => {
      const checked = sqliteRow.safeParse(row);
      if (!checked.success)
        throw new Error("invalid_cards_row at row " + (index + 1) + ": " + checked.error.message);
      return checked.data;
    });
  } finally {
    db.close();
  }
}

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

export function computeSnapshotDigests(records: readonly FrozenRawRecord[]): SnapshotDigests {
  const sorted = [...records].sort((a, b) => a.printId - b.printId);

  const idsJson = JSON.stringify(sorted.map((r) => r.printId));

  const proj09 = sorted.map((r) => {
    const d = r.parsedDetail ?? {};
    return [
      r.printId,
      r.row.name,
      ...PROJECTION_09_DETAIL_FIELDS.map((k) => (k in d ? d[k] : null)),
    ];
  });
  const proj09Json = JSON.stringify(proj09);

  const proj7 = sorted.map((r) => [
    r.printId,
    r.row.name,
    r.row.yoren_code,
    r.row.card_type,
    r.row.commodity_code,
    r.row.list_json,
    r.row.detail_json,
  ]);
  const proj7Json = JSON.stringify(proj7);

  return {
    printIdsSha256: sha256Hex(idsJson),
    projection09Sha256: sha256Hex(proj09Json),
    sevenColumnSha256: sha256Hex(proj7Json),
  };
}

/**
 * Stages 1 & 2: Verify scope completeness, deduplicate idempotent deliveries,
 * detect conflicting duplicates / cross-location identity mismatches, and freeze raw snapshot.
 */
export function freezeSourceSnapshot(
  rawRows: readonly RawCardRow[],
  declared: SourceScopeDeclaration,
): FrozenSourceSnapshot {
  const scope = deepFreeze(structuredClone(declared));
  const batchBlockingErrors: string[] = [];
  const deduplicatedDeliveries: number[] = [];

  const checked = SourceScopeSchema.safeParse(scope);
  if (!checked.success) batchBlockingErrors.push("invalid_scope: " + checked.error.message);
  if (scope.scopeKind === "delta_changeset")
    batchBlockingErrors.push(
      "unmaterialized_delta: supply a complete target snapshot and a confirmed predecessor",
    );
  if (!rawRows.length && scope.attestation?.printCount !== 0)
    batchBlockingErrors.push("empty_source_not_attested");
  if (!scope.completeCredential) {
    batchBlockingErrors.push(
      "scope_incomplete_credential: source delivery lacks completion credential",
    );
  }

  if (scope.expectedSliceIds && scope.expectedSliceIds.length > 0) {
    const received = new Set(scope.receivedSliceIds ?? []);
    for (const row of rawRows) {
      if (row.sliceId) received.add(row.sliceId);
    }
    const missingSlices = scope.expectedSliceIds.filter((s) => !received.has(s));
    if (missingSlices.length > 0) {
      batchBlockingErrors.push(
        `scope_missing_slices: missing slices [${missingSlices.join(", ")}]`,
      );
    }
  }

  if (scope.expectedCommodities && scope.expectedCommodities.length > 0) {
    const presentCommodities = new Set(
      rawRows.map((r) => r.commodity_code).filter((c): c is string => Boolean(c)),
    );
    const missingCommodities = scope.expectedCommodities.filter((c) => !presentCommodities.has(c));
    if (missingCommodities.length > 0) {
      batchBlockingErrors.push(
        `scope_missing_commodities: missing commodities [${missingCommodities.join(", ")}]`,
      );
    }
  }

  // Deduplicate identical deliveries with matching credential; fail on conflicting duplicate print IDs (P01 / P34)
  const seenById = new Map<number, RawCardRow>();
  for (const row of rawRows) {
    if (!Number.isSafeInteger(row.id) || row.id <= 0)
      batchBlockingErrors.push("invalid_print_id: " + String(row.id));
    const existing = seenById.get(row.id);
    if (!existing) {
      seenById.set(row.id, Object.freeze({ ...row }));
      continue;
    }
    const identicalPayload =
      existing.name === row.name &&
      existing.yoren_code === row.yoren_code &&
      existing.card_type === row.card_type &&
      existing.commodity_code === row.commodity_code &&
      existing.list_json === row.list_json &&
      existing.detail_json === row.detail_json;
    if (
      identicalPayload &&
      typeof existing.deliveryCredential === "string" &&
      Boolean(existing.deliveryCredential.trim()) &&
      row.deliveryCredential !== undefined &&
      existing.deliveryCredential === row.deliveryCredential
    ) {
      deduplicatedDeliveries.push(row.id);
      continue;
    }
    batchBlockingErrors.push(
      `duplicate_print_id: print ${row.id} delivered multiple times (${identicalPayload ? "without matching delivery credential" : "with conflicting content"})`,
    );
  }

  // Sort deterministically by numeric printId so slice delivery order never changes output (P02)
  const orderedRows = [...seenById.values()].sort((a, b) => a.id - b.id);
  const records: FrozenRawRecord[] = [];
  const recordById = new Map<number, FrozenRawRecord>();
  let identityMismatchCount = 0;
  const withdrawals = new Set<number>();
  for (const id of scope.withdrawnPrintIds ?? []) {
    if (withdrawals.has(id) || seenById.has(id))
      batchBlockingErrors.push("contradictory_withdrawal: " + id);
    withdrawals.add(id);
  }

  for (const row of orderedRows) {
    const listParsed = parseJsonObject(row.list_json);
    const detailParsed = parseJsonObject(row.detail_json);
    const crossIssues: string[] = [];
    const unknownKeys: string[] = [];

    if (listParsed.error) crossIssues.push(`list_json_parse_error: ${listParsed.error}`);
    if (detailParsed.error) crossIssues.push(`detail_json_parse_error: ${detailParsed.error}`);
    if (row.detail_json === null) crossIssues.push("detail_json_missing");

    const l = listParsed.obj;
    const d = detailParsed.obj;

    const validText = (v: unknown) => typeof v === "string" && v.trim().length > 0;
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
    if (crossIssues.length) identityMismatchCount++;
    deepFreeze(rec);
    records.push(rec);
    recordById.set(row.id, rec);
  }

  // Systemic cross-location misalignment blocks the entire batch (P03)
  if (
    identityMismatchCount >= 3 ||
    (records.length > 0 && identityMismatchCount / records.length > 0.05)
  ) {
    batchBlockingErrors.push(
      `systemic_identity_mismatch: ${identityMismatchCount} cross-location identity mismatches across ${records.length} prints`,
    );
  }

  const digests = computeSnapshotDigests(records);
  const expected = scope.attestation;
  if (
    expected &&
    (records.length !== expected.printCount ||
      digests.printIdsSha256 !== expected.printIdsSha256 ||
      digests.sevenColumnSha256 !== expected.sevenColumnSha256)
  )
    batchBlockingErrors.push("source_attestation_mismatch");
  const sourceSnapshotId = `snap-${sha256Hex(
    JSON.stringify({
      sourceSystem: scope.sourceSystem,
      dataset: scope.dataset,
      region: scope.region,
      language: scope.language,
      scopeKind: scope.scopeKind,
      sourceRevision: scope.attestation?.sourceRevision ?? null,
      parentSnapshotId: scope.parentSnapshotId ?? null,
      coverage: [...(scope.expectedCommodities ?? [])].sort(),
      expectedSlices: [...(scope.expectedSliceIds ?? [])].sort(),
      receivedSlices: [
        ...new Set([
          ...(scope.receivedSliceIds ?? []),
          ...records.flatMap((r) => (r.row.sliceId ? [r.row.sliceId] : [])),
        ]),
      ].sort(),
      withdrawn: [...withdrawals].sort((a, b) => a - b),
      sevenColumnSha256: digests.sevenColumnSha256,
    }),
  ).slice(0, 16)}`;

  return Object.freeze({
    sourceSnapshotId,
    scope,
    records: Object.freeze(records),
    recordById,
    digests: Object.freeze(digests),
    batchBlockingErrors: Object.freeze(batchBlockingErrors),
    deduplicatedDeliveries: Object.freeze(deduplicatedDeliveries),
  });
}

/** Only used on newly owned, acyclic snapshot/evidence data. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
