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

/**
 * Stage 1 & 2 SQLite reader: strictly read-only consistent view (`readOnly: true`).
 * Never writes or alters upstream `cards.sqlite3`.
 */
export function loadRowsFromSqliteReadOnly(sqlitePath: string): RawCardRow[] {
  const db = new DatabaseSync(sqlitePath, { readOnly: true });
  try {
    db.exec("PRAGMA query_only = ON");
    const stmt = db.prepare(
      `SELECT id, name, yoren_code, card_type, commodity_code, image_url, cdn_image_url, list_json, detail_json, updated_at, local_image_path
       FROM cards
       ORDER BY id ASC`,
    );
    const rawRows = stmt.all() as unknown as RawCardRow[];
    return rawRows.map((r) => ({
      id: Number(r.id),
      name: r.name ?? null,
      yoren_code: r.yoren_code ?? null,
      card_type: r.card_type ?? null,
      commodity_code: r.commodity_code ?? null,
      image_url: r.image_url ?? null,
      cdn_image_url: r.cdn_image_url ?? null,
      list_json: String(r.list_json ?? ""),
      detail_json:
        r.detail_json === null || r.detail_json === undefined ? null : String(r.detail_json),
      updated_at: r.updated_at ?? null,
      local_image_path: r.local_image_path ?? null,
    }));
  } finally {
    db.close();
  }
}

function asStr(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return String(v);
}

function parseJsonObject(raw: string | null): {
  readonly obj: Record<string, unknown> | null;
  readonly error: string | null;
} {
  if (raw === null) return { obj: null, error: null };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { obj: null, error: "JSON top-level value is not an object" };
    }
    return { obj: parsed as Record<string, unknown>, error: null };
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
  scope: SourceScopeDeclaration,
): FrozenSourceSnapshot {
  const batchBlockingErrors: string[] = [];
  const deduplicatedDeliveries: number[] = [];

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
    const existing = seenById.get(row.id);
    if (!existing) {
      seenById.set(row.id, row);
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
      existing.deliveryCredential !== undefined &&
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

    if (l) {
      for (const k of Object.keys(l)) {
        if (!KNOWN_LIST_KEYS.has(k)) unknownKeys.push(`list.${k}`);
      }
      if ("id" in l && Number(l["id"]) !== row.id) {
        crossIssues.push(`id_mismatch: table=${row.id} vs list=${String(l["id"])}`);
        identityMismatchCount += 1;
      }
      if ("name" in l && asStr(l["name"]) !== row.name) {
        crossIssues.push(`name_mismatch: table=${row.name} vs list=${asStr(l["name"])}`);
        identityMismatchCount += 1;
      }
      if ("cardType" in l && asStr(l["cardType"]) !== row.card_type) {
        crossIssues.push(
          `cardType_mismatch: table=${row.card_type} vs list=${asStr(l["cardType"])}`,
        );
        identityMismatchCount += 1;
      }
      if ("commodityCode" in l && asStr(l["commodityCode"]) !== row.commodity_code) {
        crossIssues.push(
          `commodityCode_mismatch: table=${row.commodity_code} vs list=${asStr(l["commodityCode"])}`,
        );
      }
      if ("yorenCode" in l && asStr(l["yorenCode"]) !== row.yoren_code) {
        crossIssues.push(
          `yorenCode_mismatch: table=${row.yoren_code} vs list=${asStr(l["yorenCode"])}`,
        );
      }
    }

    if (d) {
      for (const k of Object.keys(d)) {
        if (!KNOWN_DETAIL_KEYS.has(k)) unknownKeys.push(`detail.${k}`);
      }
      if ("id" in d && Number(d["id"]) !== row.id) {
        crossIssues.push(`id_mismatch: table=${row.id} vs detail=${String(d["id"])}`);
        identityMismatchCount += 1;
      }
      if ("cardName" in d && asStr(d["cardName"]) !== row.name) {
        crossIssues.push(`name_mismatch: table=${row.name} vs detail=${asStr(d["cardName"])}`);
        identityMismatchCount += 1;
      }
      if ("cardType" in d && asStr(d["cardType"]) !== row.card_type) {
        crossIssues.push(
          `cardType_mismatch: table=${row.card_type} vs detail=${asStr(d["cardType"])}`,
        );
        identityMismatchCount += 1;
      }
      if ("commodityCode" in d && asStr(d["commodityCode"]) !== row.commodity_code) {
        crossIssues.push(
          `commodityCode_mismatch: table=${row.commodity_code} vs detail=${asStr(d["commodityCode"])}`,
        );
      }
      if ("yorenCode" in d && asStr(d["yorenCode"]) !== row.yoren_code) {
        crossIssues.push(
          `yorenCode_mismatch: table=${row.yoren_code} vs detail=${asStr(d["yorenCode"])}`,
        );
      }
      if (l) {
        for (const shared of ["pokemonType", "specialCard", "energyType"] as const) {
          if (shared in l && shared in d && asStr(l[shared]) !== asStr(d[shared])) {
            crossIssues.push(
              `list_detail_mismatch_${shared}: list=${asStr(l[shared])} vs detail=${asStr(d[shared])}`,
            );
          }
        }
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
  const sourceSnapshotId = `snap-${sha256Hex(
    JSON.stringify({
      sourceSystem: scope.sourceSystem,
      dataset: scope.dataset,
      region: scope.region,
      language: scope.language,
      scopeKind: scope.scopeKind,
      sevenColumnSha256: digests.sevenColumnSha256,
    }),
  ).slice(0, 16)}`;

  return {
    sourceSnapshotId,
    scope,
    records,
    recordById,
    digests,
    batchBlockingErrors,
    deduplicatedDeliveries,
  };
}
