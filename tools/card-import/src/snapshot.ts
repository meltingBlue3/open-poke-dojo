import { z } from "zod";
import crypto from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type {
  FrozenRawRecord,
  FrozenSourceSnapshot,
  RawCardRow,
  SnapshotDigests,
  SourceScopeDeclaration,
} from "./types.js";
import { deepFreeze, freezeRawRecord } from "./snapshot-record.js";
import { verifyScope, deduplicateRows, validateWithdrawals } from "./snapshot-scope.js";
export { deepFreeze } from "./snapshot-record.js";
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

  verifyScope(rawRows, scope, batchBlockingErrors);
  const seenById = deduplicateRows(rawRows, batchBlockingErrors, deduplicatedDeliveries);
  // Sort deterministically by numeric printId so slice delivery order never changes output (P02)
  const orderedRows = [...seenById.values()].sort((a, b) => a.id - b.id);
  const records: FrozenRawRecord[] = [];
  const recordById = new Map<number, FrozenRawRecord>();
  let identityMismatchCount = 0;
  const withdrawals = validateWithdrawals(scope, seenById, batchBlockingErrors);
  for (const row of orderedRows) {
    const rec = freezeRawRecord(row);
    if (rec.crossLocationIssues.length) identityMismatchCount++;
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
