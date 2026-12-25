import { SourceScopeSchema } from "./scope.js";
import type { RawCardRow, SourceScopeDeclaration } from "./types.js";
export function verifyScope(
  rawRows: readonly RawCardRow[],
  scope: SourceScopeDeclaration,
  batchBlockingErrors: string[],
) {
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
  verifyCoverage(rawRows, scope, batchBlockingErrors);
}
function verifyCoverage(
  rawRows: readonly RawCardRow[],
  scope: SourceScopeDeclaration,
  batchBlockingErrors: string[],
) {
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
}
function identicalDelivery(existing: RawCardRow, row: RawCardRow) {
  const identicalPayload =
    existing.name === row.name &&
    existing.yoren_code === row.yoren_code &&
    existing.card_type === row.card_type &&
    existing.commodity_code === row.commodity_code &&
    existing.list_json === row.list_json &&
    existing.detail_json === row.detail_json;
  return {
    identicalPayload,
    matchingCredential:
      typeof existing.deliveryCredential === "string" &&
      Boolean(existing.deliveryCredential.trim()) &&
      row.deliveryCredential !== undefined &&
      existing.deliveryCredential === row.deliveryCredential,
  };
}
export function deduplicateRows(
  rawRows: readonly RawCardRow[],
  batchBlockingErrors: string[],
  deduplicatedDeliveries: number[],
) {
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
    const { identicalPayload, matchingCredential } = identicalDelivery(existing, row);
    if (identicalPayload && matchingCredential) {
      deduplicatedDeliveries.push(row.id);
      continue;
    }
    batchBlockingErrors.push(
      `duplicate_print_id: print ${row.id} delivered multiple times (${identicalPayload ? "without matching delivery credential" : "with conflicting content"})`,
    );
  }
  return seenById;
}
export function validateWithdrawals(
  scope: SourceScopeDeclaration,
  seenById: Map<number, RawCardRow>,
  batchBlockingErrors: string[],
) {
  const withdrawals = new Set<number>();
  for (const id of scope.withdrawnPrintIds ?? []) {
    if (withdrawals.has(id) || seenById.has(id))
      batchBlockingErrors.push("contradictory_withdrawal: " + id);
    withdrawals.add(id);
  }
  return withdrawals;
}
