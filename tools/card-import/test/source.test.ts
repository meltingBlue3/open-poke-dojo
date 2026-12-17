import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanSinglePrint } from "../src/cleaning.js";
import { describe, it, expect } from "vitest";
import {
  loadRowsFromSqliteReadOnly,
  freezeSourceSnapshot,
  computeSnapshotDigests,
} from "../src/snapshot.js";
import { gxRow, insuranceRow } from "./decision-fixtures.js";
import type { SourceScopeDeclaration } from "../src/types.js";

const scope: SourceScopeDeclaration = {
  sourceSystem: "fixture",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  scopeKind: "full_snapshot",
  completeCredential: true,
  effectiveAt: "2026-12-16T00:00:00Z",
};
describe("snapshot scope and isolation", () => {
  it("refuses an unproven empty source, unmaterialized deltas and contradictory withdrawals", () => {
    const row = gxRow();
    expect(freezeSourceSnapshot([], scope).batchBlockingErrors).not.toEqual([]);
    for (const change of [
      { scopeKind: "delta_changeset" as const },
      { withdrawnPrintIds: [row.id, row.id] },
      { effectiveAt: "2026-00-40" },
    ]) {
      expect(freezeSourceSnapshot([row], { ...scope, ...change }).batchBlockingErrors).not.toEqual(
        [],
      );
    }
  });
  it("detaches captured evidence from the producer and differentiates slices and withdrawal identities", () => {
    const mutable = { ...insuranceRow() };
    const original = mutable.name;
    const snapshot = freezeSourceSnapshot([mutable], scope);
    mutable.name = "changed";
    expect(snapshot.records[0]!.row.name).toBe(original);
    expect(computeSnapshotDigests(snapshot.records)).toEqual(snapshot.digests);
    const x = freezeSourceSnapshot([gxRow()], { ...scope, withdrawnPrintIds: [100] });
    const y = freezeSourceSnapshot([gxRow()], { ...scope, withdrawnPrintIds: [101] });
    expect(x.sourceSnapshotId).not.toBe(y.sourceSnapshotId);
  });
});
it("keeps duplicate keys as raw evidence and refuses to bind the last value", () => {
  const r = gxRow();
  for (const [column, raw] of [
    ["detail_json", r.detail_json!.replace('"hp":270', '"hp":1,"h\\u0070":270')],
    [
      "detail_json",
      r.detail_json!.replace('"abilityName":"报复"', '"abilityName":"报复","abilityName":"报复"'),
    ],
    ["list_json", r.list_json.replace('"id":1716', '"id":1716,"id":1716')],
  ] as const) {
    const rec = freezeSourceSnapshot([{ ...r, [column]: raw }], scope).records[0]!;
    expect(rec.row[column]).toBe(raw);
    expect(rec.crossLocationIssues).toContainEqual(
      expect.stringContaining(column + "_parse_error: duplicate_json_key"),
    );
    expect(cleanSinglePrint(rec).rawSlots).toEqual([]);
  }
});
it("distinguishes object boundaries and escaped quotes from duplicate keys", () => {
  const r = gxRow();
  const d = JSON.parse(r.detail_json!) as Record<string, unknown>;
  const detail_json = JSON.stringify({
    ...d,
    ruleText: '}} { "hp":1, "hp":2 \\ " }',
    siblings: [{ 'a"b': 1 }, { 'a"b': 2 }],
  });
  const rec = freezeSourceSnapshot([{ ...r, detail_json }], scope).records[0]!;
  expect(rec.crossLocationIssues).toEqual([]);
  expect(rec.parsedDetail?.["hp"]).toBe(270);
});
it("does not coerce identity fields or call trim on untrusted values", () => {
  const r = gxRow();
  const d = JSON.parse(r.detail_json!) as Record<string, unknown>;
  for (const change of [{ id: "1716" }, { cardType: 1 }, { cardName: { toString: false } }]) {
    const rec = freezeSourceSnapshot(
      [{ ...r, detail_json: JSON.stringify({ ...d, ...change }) }],
      scope,
    ).records[0]!;
    expect(rec.crossLocationIssues[0]).toContain("missing_or_invalid_identity");
  }
  const bad = {
    ...r,
    name: 42 as unknown as string,
    deliveryCredential: true as unknown as string,
  };
  const frozen = freezeSourceSnapshot([bad, bad], scope);
  expect(frozen.records[0]?.crossLocationIssues).toContain("missing_table_identity");
  expect(frozen.deduplicatedDeliveries).toEqual([]);
});
it("checks SQLite column shape even on an empty table and rejects unexpected storage classes", () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-source-"));
  const file = join(dir, "fixture.sqlite3");
  try {
    const db = new DatabaseSync(file);
    try {
      db.exec(
        "CREATE TABLE cards(id,name,yoren_code,card_type,commodity_code,image_url,cdn_image_url,list_json,detail_json,updated_at,local_image_path)",
      );
      expect(loadRowsFromSqliteReadOnly(file)).toEqual([]);
      db.exec("INSERT INTO cards(id,name,list_json) VALUES('1716',1,X'7B7D')");
      expect(() => loadRowsFromSqliteReadOnly(file)).toThrow(/invalid_cards_row/);
      db.exec("DELETE FROM cards; ALTER TABLE cards ADD COLUMN unknown_rule TEXT");
      expect(() => loadRowsFromSqliteReadOnly(file)).toThrow(/cards_schema_mismatch.*unknown_rule/);
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
