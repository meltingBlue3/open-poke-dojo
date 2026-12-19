import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PipelineBatchManifestSchema } from "@open-poke-dojo/cards";
import { readConfirmedSource } from "../src/index.js";
import { artifactDirectory } from "../src/artifacts.js";
import * as lineage from "../src/lineage.js";
import { AtomicHandoffStore } from "../src/handoff.js";
import { runCardPipeline, writeBatchArtifacts } from "../src/pipeline.js";
import { digest, digestRows } from "../src/proof.js";
import { DEFAULT_AUDITED_DECISIONS } from "../src/decisions.js";
import type { PipelineResult, RawCardRow, SourceScopeDeclaration } from "../src/types.js";
import {
  attestedFixture,
  gxRow,
  insuranceRow,
  readerRow,
  missingRetreatRow,
} from "./decision-fixtures.js";

const scope: SourceScopeDeclaration = {
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  scopeKind: "full_snapshot",
  completeCredential: true,
  effectiveAt: "2026-12-16T00:00:00Z",
};
const confirmedAt = "2026-12-16T01:00:00Z";
function hp(value: number): RawCardRow {
  const row = readerRow();
  return { ...row, detail_json: JSON.stringify({ ...JSON.parse(row.detail_json!), hp: value }) };
}
function candidate(rows: RawCardRow[], previous?: PipelineResult) {
  return runCardPipeline({
    rawRows: rows,
    scope: attestedFixture(scope, rows),
    purpose: "formal",
    ...(previous ? { previous } : {}),
  });
}
function submit(
  result: PipelineResult,
  handoffId = "initial",
  parent = result.manifest.predecessorBatchId,
) {
  return store.confirmHandoff({
    result,
    handoffId,
    expectedPredecessorBatchId: parent,
    confirmedAt,
  });
}
let root: string;
let store: AtomicHandoffStore;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(tmpdir(), "opd-handoff-"));
  store = new AtomicHandoffStore(root);
  return () => {
    vi.restoreAllMocks();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  };
});

describe("spec 13 durable publication and recovery", () => {
  it("stages seven verifiable materials before confirmation and rebuilds a baseline from the receipt alone", () => {
    const rows = [gxRow(), insuranceRow()];
    const r = candidate(rows);
    expect(r.identities.confirmedBatchId).toBeNull();
    const dir = writeBatchArtifacts(r, root);
    expect(store.openReadHandle()).toBeNull();
    expect(store.getPending()).toEqual([]);
    const names = fs.readdirSync(dir).sort();
    expect(names).toHaveLength(7);
    const manifest = PipelineBatchManifestSchema.parse(
      JSON.parse(fs.readFileSync(path.join(dir, names[0]!), "utf8")),
    );
    expect(Object.keys(manifest.materials!).sort()).toEqual(names.slice(1));
    const fragments = fs
      .readFileSync(path.join(dir, names[3]!), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(fragments[0].slots).toHaveLength(3);
    expect(fragments[0].rewards[0].literal).toBe("3");
    expect(fragments[1].segments.map((s: { rawText: string }) => s.rawText).join("")).toBe(
      JSON.parse(rows[1]!.detail_json!).ruleText,
    );
    expect(submit(r).status).toBe("confirmed");
    expect(r.identities.confirmedBatchId).toBeNull();
    const restored = new AtomicHandoffStore(root).loadBatch();
    expect(restored.identities.confirmedBatchId).toBe(r.manifest.batchId);
    expect(restored.snapshot.records.map((e) => e.row)).toEqual(rows);
    expect(restored.decisions).toEqual(DEFAULT_AUDITED_DECISIONS);
    expect(restored.snapshot.digests).toEqual(r.snapshot.digests);
    expect(restored.issues).toEqual(r.issues);
    expect(restored.reverseDependencies).toEqual(r.reverseDependencies);
    expect(restored.archives).toEqual(r.archives);
  });

  it("requires independently attested coverage, including empty scopes, and never promotes validation", () => {
    for (const rawRows of [[], [hp(90)]]) {
      const r = runCardPipeline({ rawRows, scope, purpose: "formal" });
      expect(r.gates.find((g) => g.gate === "source")?.passed).toBe(false);
      expect(submit(r).status).toBe("rejected_incomplete_gates");
      expect(() => writeBatchArtifacts(r, root)).toThrow();
    }
    const rows = [hp(90)];
    const v = runCardPipeline({ rawRows: rows, scope: attestedFixture(scope, rows) });
    expect(v.canHandoff).toBe(false);
    expect(submit(v).status).toBe("rejected_validation_only");
    expect(writeBatchArtifacts(v, root)).toBe(artifactDirectory(root, v.manifest.batchId, true));
    expect(store.getCurrentBatchId()).toBeNull();
    const approvedEmpty = candidate([]);
    expect(submit(approvedEmpty).status).toBe("confirmed");
    expect(store.loadBatch().archives).toEqual([]);
  });

  it("binds a reviewed 09 difference to the exact scope and catches edits outside the 09 projection", () => {
    const matrix09Path = path.resolve(
      import.meta.dirname,
      "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
    );
    const rawRows = [hp(70)];
    const source = attestedFixture(scope, rawRows);
    const input = { rawRows, scope: source, purpose: "formal" as const, matrix09Path };
    const unreviewed = runCardPipeline(input);
    expect(unreviewed.gates.find((g) => g.gate === "source")!.blockers).toContain(
      "new_snapshot_needs_reviewed_diff",
    );
    expect(unreviewed.canHandoff).toBe(false);
    const reviewed = (rows: RawCardRow[]) => {
      const proof = attestedFixture(scope, rows);
      return runCardPipeline({
        ...input,
        rawRows: rows,
        scope: {
          ...proof,
          attestation: {
            ...proof.attestation!,
            approvedMatrixDiffSha256: unreviewed.verification.matrixDiffSha256!,
          },
        },
      });
    };
    const approved = reviewed(rawRows);
    expect(approved.canHandoff).toBe(true);
    expect(submit(approved).status).toBe("confirmed");
    const restored = store.loadBatch().matrix09Check!;
    expect(Object.getPrototypeOf(restored.slotMembers)).toBeNull();
    expect(Object.getPrototypeOf(restored.slotsByMember)).toBeNull();
    expect(isDeepStrictEqual(restored, approved.matrix09Check)).toBe(true);
    const changed = reviewed([hp(80)]);
    expect(changed.snapshot.digests.projection09Sha256).toBe(
      approved.snapshot.digests.projection09Sha256,
    );
    expect(changed.verification.matrixDiffSha256).not.toBe(approved.verification.matrixDiffSha256);
    expect(changed.canHandoff).toBe(false);
  });

  it("P35 refuses predecessor substitution, a claimed but unverified baseline and changes of source coverage", () => {
    const a = candidate([hp(60)]);
    expect(submit(a).status).toBe("confirmed");
    const previous = store.loadBatch();
    const b = candidate([hp(70)], previous);
    const stale = candidate([hp(90)], previous);
    const claimed = runCardPipeline({
      rawRows: [hp(80)],
      scope: attestedFixture(scope, [hp(80)]),
      predecessorBatchId: a.manifest.batchId,
      purpose: "formal",
    });
    expect(submit(claimed, "unverified").status).toBe("rejected_incomplete_gates");
    const other = runCardPipeline({
      rawRows: [hp(80)],
      scope: attestedFixture({ ...scope, dataset: "other" }, [hp(80)]),
      previous,
      purpose: "formal",
    });
    expect(other.verification.differences).toContain("different_source_coverage");
    expect(submit(other, "other").status).toBe("rejected_incomplete_gates");
    expect(submit(b, "second").status).toBe("confirmed");
    expect(submit(stale, "stale", b.manifest.batchId).status).toBe("rejected_stale_predecessor");
    expect(submit(stale, "stale").status).toBe("rejected_stale_predecessor");
    expect(submit(stale, "second").status).toBe("rejected_request_conflict");
    const staging = vi.spyOn(fs, "mkdtempSync");
    try {
      expect(submit(a).status).toBe("idempotent_replay");
      expect(staging).not.toHaveBeenCalled();
    } finally {
      staging.mockRestore();
    }
    expect(store.getHistory()).toHaveLength(2);
    expect(store.getCurrentBatchId()).toBe(b.manifest.batchId);
  });

  it("P37 isolates nested facts from writers, readers and already locked matches", () => {
    const a = candidate([hp(60)]);
    expect(submit(a).status).toBe("confirmed");
    const first = store.lockMatchToCurrentBatch("m");
    const old = store.openReadHandle()!;
    Object.assign(a.archives[0]!.baseFacts, { hp: 999 });
    expect(old.archives[0]!.baseFacts.hp).toBe(60);
    Object.assign(old.archives[0]!.baseFacts, { hp: 998 });
    expect(submit(a).status).toBe("rejected_incomplete_gates");
    const read = store.loadBatch();
    expect(read.archives[0]!.baseFacts.hp).toBe(60);
    const second = candidate([hp(70)], read);
    expect(submit(second, "b").status).toBe("confirmed");
    const reopened = new AtomicHandoffStore(root);
    expect(reopened.lockMatchToCurrentBatch("m")).toBe(first);
    expect(reopened.getMatchLockedBatch("m")!.archives[0]!.baseFacts.hp).toBe(60);
    expect(reopened.openReadHandle()!.archives[0]!.baseFacts.hp).toBe(70);
    Object.assign(read.archives[0]!.baseFacts, { hp: 997 });
    expect(() => candidate([hp(60)], read)).toThrow(/modified predecessor/i);
  });

  it("P40 rejects copied flags, deleted dependencies and an inconsistent in-memory index", () => {
    const r = candidate([hp(120)]);
    expect(submit({ ...r, reverseDependencies: [] }).status).toBe("rejected_incomplete_gates");
    expect(submit({ ...r }).status).toBe("rejected_incomplete_gates");
    (r.reverseDependencies as unknown[]).pop();
    expect(submit(r).status).toBe("rejected_incomplete_gates");
    const changed = candidate([hp(120)]);
    Object.assign(changed.manifest.gates[0]!, { passed: false, blockers: ["forced"] });
    expect(submit(changed).status).toBe("rejected_incomplete_gates");
    const index = candidate([hp(120)]);
    (index.archiveById as Map<number, unknown>).clear();
    expect(submit(index).status).toBe("rejected_incomplete_gates");
    expect(store.getHistory()).toEqual([]);
  });

  it("P40 stops mid-write before the manifest and refuses a staged batch missing a dependency file", () => {
    const a = candidate([hp(60)]);
    const original = submit(a).record!;
    const b = candidate([hp(80)], store.loadBatch());
    const open = fs.openSync;
    const fail = vi.spyOn(fs, "openSync").mockImplementation((file, flags, mode) => {
      if (String(file).endsWith("04-source-fragments.jsonl") && flags === "wx")
        throw new Error("injected interruption");
      return open(file, flags, mode);
    });
    try {
      expect(submit(b, "second").reason).toContain("injected interruption");
    } finally {
      fail.mockRestore();
    }
    expect(fs.readdirSync(path.join(root, "candidates"))).toEqual([original.materialBatchId]);
    const directory = writeBatchArtifacts(b, root);
    fs.unlinkSync(path.join(directory, "05-reverse-dependencies.jsonl"));
    expect(submit(b, "second").status).toBe("rejected_incomplete_gates");
    expect(store.getHistory()).toEqual([original]);
    expect(store.openReadHandle()!.archives[0]!.baseFacts.hp).toBe(60);
  });

  it("P39 rejects damaged rollback targets and refuses to mix material revisions", () => {
    const a = candidate([hp(60)]);
    const receipt = submit(a).record!;
    const b = candidate([hp(70)], store.loadBatch());
    expect(submit(b, "second").status).toBe("confirmed");
    const args = {
      handoffId: "undo",
      confirmedAt,
      targetBatchId: receipt.batchId,
      expectedPredecessorBatchId: b.manifest.batchId,
      review: {
        reviewer: "review",
        reason: "target restrictions rechecked",
        targetDigest: receipt.manifestSha256,
      },
    };
    const old = artifactDirectory(root, receipt.batchId);
    fs.appendFileSync(path.join(old, "05-reverse-dependencies.jsonl"), "{}\n");
    expect(() => store.openReadHandle(receipt.batchId)).toThrow(/digest mismatch/i);
    expect(store.rollbackToBatch(args).status).toBe("rejected_incomplete_gates");
    expect(store.getPending()).toHaveLength(2);
    expect(store.getCurrentBatchId()).toBe(b.manifest.batchId);
    expect(store.loadBatch().archives[0]!.baseFacts.hp).toBe(70);
  });

  it("P39 binds a reviewed rollback to immutable evidence, reports its diff and allows a verified successor", () => {
    const a = candidate([hp(60)]);
    const first = submit(a).record!;
    const b = candidate([hp(80), insuranceRow()], store.loadBatch());
    expect(submit(b, "second").status).toBe("confirmed");
    store.lockMatchToCurrentBatch("locked");
    const request = {
      handoffId: "restore",
      confirmedAt,
      targetBatchId: first.batchId,
      expectedPredecessorBatchId: b.manifest.batchId,
      review: {
        reviewer: "review",
        reason: "prior source still valid",
        targetDigest: first.manifestSha256,
      },
    };
    expect(store.rollbackToBatch({ ...request, handoffId: first.handoffId }).status).toBe(
      "rejected_request_conflict",
    );
    const rollback = store.rollbackToBatch(request).record!;
    expect(rollback.materialBatchId).toBe(first.batchId);
    expect(rollback.changes).toEqual({
      addedPrintIds: [],
      changedPrintIds: [readerRow().id],
      withdrawnPrintIds: [insuranceRow().id],
    });
    const reader = new AtomicHandoffStore(root);
    expect(reader.getMatchLockedBatch("locked")!.batchId).toBe(b.manifest.batchId);
    expect(reader.rollbackToBatch(request).status).toBe("idempotent_replay");
    expect(reader.getPending().map((r) => r.handoffId)).toEqual(["initial", "second", "restore"]);
    const next = candidate([hp(90)], reader.loadBatch());
    expect(next.manifest.predecessorBatchId).toBe(rollback.batchId);
    expect(next.verification.transition.predecessorBatchId).toBe(rollback.batchId);
    expect(submit(next, "following").status).toBe("confirmed");
    expect(reader.openReadHandle(rollback.batchId)!.archives[0]!.baseFacts.hp).toBe(60);
  });

  it("P27 P28 P30 preserve review identities across restarts and old decisions after a revocation", () => {
    const rows = [missingRetreatRow(), gxRow()];
    const a = candidate(rows);
    expect(submit(a).status).toBe("confirmed");
    const before = new AtomicHandoffStore(root).loadBatch();
    const same = candidate(rows, before);
    expect(same.verification.reused).toHaveLength(2);
    expect(same.issues.length).toBeGreaterThan(0);
    expect(same.issues).toEqual(before.issues);
    expect(same.verification.transition.review).toEqual({
      opened: [],
      retained: before.issues.map((i) => i.issueKey).sort(),
      retired: [],
    });
    expect(submit(same, "same").status).toBe("confirmed");
    const previous = store.loadBatch();
    const withdrawn = runCardPipeline({
      rawRows: rows,
      scope: attestedFixture(scope, rows),
      previous,
      purpose: "formal",
      decisions: [],
    });
    expect(withdrawn.verification.differences).toEqual([]);
    expect(withdrawn.archiveById.get(1716)!.dataAvailability).toBe("review_or_reject_only");
    expect(submit(withdrawn, "withdraw").status).toBe("confirmed");
    expect(store.loadBatch().verification.transition.evidenceChanges.map((c) => c.printId)).toEqual(
      [1716],
    );
    expect(store.loadBatch().decisions).toEqual([]);
    const old = store.loadBatch(a.manifest.batchId);
    expect(old.decisions).toEqual(DEFAULT_AUDITED_DECISIONS);
    expect(old.archiveById.get(1716)!.dataAvailability).toBe("ready_for_authoring");
    expect(old.archives).toEqual(before.archives);
    const inherited = candidate(rows, store.loadBatch());
    expect(inherited.decisions).toEqual([]);
    expect(inherited.archiveById.get(1716)!.dataAvailability).toBe("review_or_reject_only");
    const restored = store.rollbackToBatch({
      handoffId: "outdated",
      confirmedAt,
      targetBatchId: a.manifest.batchId,
      expectedPredecessorBatchId: withdrawn.manifest.batchId,
      review: {
        reviewer: "review",
        reason: "old file available",
        targetDigest: store.getHistory()[0]!.manifestSha256,
      },
    });
    expect(restored.status).toBe("rejected_incomplete_gates");
    expect(restored.reason).toContain("1716");
    expect(store.getCurrentBatchId()).toBe(withdrawn.manifest.batchId);
  });

  it("binds source fragment bytes to candidate identity and rechecks them on write", () => {
    const a = candidate([gxRow()]);
    const original = lineage.buildLineage;
    const altered = vi.spyOn(lineage, "buildLineage").mockImplementation((...params) => ({
      ...original(...params),
      formatRevision: "fixture",
    }));
    try {
      const b = candidate([gxRow()]);
      expect(b.archives).toEqual(a.archives);
      expect(b.verification.expectedFragmentsSha256).not.toBe(
        a.verification.expectedFragmentsSha256,
      );
      expect(b.manifest.batchId).not.toBe(a.manifest.batchId);
      expect(submit(a).status).toBe("rejected_incomplete_gates");
      expect(store.getCurrentBatchId()).toBeNull();
      expect(submit(b).status).toBe("confirmed");
      expect(store.loadBatch().manifest.materials?.["04-source-fragments.jsonl"]).toBe(
        b.verification.expectedFragmentsSha256,
      );
    } finally {
      altered.mockRestore();
    }
  });

  it("P34 resumes only complete segments with matching input, version and checksum", () => {
    const rows = [gxRow(), insuranceRow(), hp(100)];
    const controller = new AbortController();
    const checkpointDir = path.join(root, "checkpoints");
    const opts = {
      rawRows: rows,
      scope: attestedFixture(scope, rows),
      purpose: "formal" as const,
      checkpointDir,
      chunkSize: 1,
    };
    const rename = fs.renameSync;
    const moves = vi.spyOn(fs, "renameSync").mockImplementationOnce((from, to) => {
      rename(from, to);
      controller.abort(new Error("interrupted at the segment boundary"));
    });
    expect(() => runCardPipeline({ ...opts, signal: controller.signal })).toThrow(/interrupted/);
    expect(fs.readdirSync(checkpointDir)).toHaveLength(1);
    const first = path.join(checkpointDir, fs.readdirSync(checkpointDir)[0]!, "segment.json");
    fs.writeFileSync(first + ".partial", "bad");
    expect(store.getCurrentBatchId()).toBeNull();
    const resumed = runCardPipeline(opts);
    expect(moves).toHaveBeenCalledTimes(3);
    const fresh = candidate(rows);
    expect(resumed.manifest).toEqual(fresh.manifest);
    expect(digestRows(resumed.reverseDependencies)).toEqual(digestRows(fresh.reverseDependencies));
    expect(resumed.archives.map((a) => a.printId)).toEqual([1716, 12402, 15283]);
    expect(submit(resumed).status).toBe("confirmed");
    const altered = JSON.parse(fs.readFileSync(first, "utf8"));
    altered.archives[0].baseFacts.hp = 999;
    fs.writeFileSync(first, JSON.stringify(altered));
    expect(() => runCardPipeline(opts)).toThrow(/segment evidence/);
    expect(store.loadBatch().archives).toEqual(fresh.archives);
  });
});

describe("spec 12 read-only intake", () => {
  it("CP01 reads a named confirmation and preserves rollback provenance with the same 04 bytes", () => {
    const one = submit(candidate([gxRow(), insuranceRow()])).record!;
    const two = submit(
      candidate([gxRow(), insuranceRow(), hp(80)], store.loadBatch(one.batchId)),
      "second",
    ).record!;
    const three = store.rollbackToBatch({
      handoffId: "third",
      targetBatchId: one.batchId,
      expectedPredecessorBatchId: two.batchId,
      confirmedAt,
      review: { reviewer: "test", reason: "restore", targetDigest: one.manifestSha256 },
    }).record!;
    const before = fs.readFileSync(path.join(root, "handoffs.sqlite3"));
    const a = readConfirmedSource(root, one.batchId, one.manifestSha256);
    const b = readConfirmedSource(root, three.batchId, one.manifestSha256);
    expect(a.receipt).toEqual(one);
    expect(b.receipt).toEqual(three);
    expect(b.manifest).toEqual(a.manifest);
    expect(b.manifest.batchId).toBe(one.batchId);
    expect(b.receipt.batchId).not.toBe(b.manifest.batchId);
    expect(b.printIds).toEqual([1716, 12402]);
    expect(b.readPrint(1716).lineage).toEqual(a.readPrint(1716).lineage);
    expect(b.readPrint(1716).lineage.slots[2]).toMatchObject({
      sourceFieldPath: "detail.abilityItemList[3]",
      originalOrder: 3,
    });
    expect(b.readPrint(1716).lineage.corrections.length).toBeGreaterThan(0);
    expect(b.readPrint(12402).lineage.segments.length).toBeGreaterThan(1);
    expect(() => b.readPrint(15283)).toThrow(/15283/);
    expect(fs.readFileSync(path.join(root, "handoffs.sqlite3")).equals(before)).toBe(true);
    expect(store.getCurrentBatchId()).toBe(three.batchId);
    expect(store.getPending()).toHaveLength(3);
  });
});

it("CP02 rejects missing 04 and swapped 03 with unchanged counts, keeping a prior read detached", () => {
  const a = submit(candidate([hp(80)])).record!;
  const b = submit(candidate([hp(90)], store.loadBatch(a.batchId)), "other").record!;
  const source = readConfirmedSource(root, a.batchId, a.manifestSha256);
  const dir = artifactDirectory(root, a.batchId);
  fs.copyFileSync(
    path.join(artifactDirectory(root, b.batchId), "03-print-archives.jsonl"),
    path.join(dir, "03-print-archives.jsonl"),
  );
  expect(() => readConfirmedSource(root, a.batchId, a.manifestSha256)).toThrow(/03-print-archives/);
  const print = source.readPrint(readerRow().id);
  expect(print.archive.baseFacts.hp).toBe(80);
  expect(Object.isFrozen(print.lineage.slots)).toBe(true);
  fs.unlinkSync(path.join(artifactDirectory(root, b.batchId), "04-source-fragments.jsonl"));
  expect(() => readConfirmedSource(root, b.batchId, b.manifestSha256)).toThrow(
    /04-source-fragments/,
  );
});

it("CP03 never creates storage or accepts an unstamped candidate, invalid locator or implicit head", () => {
  const r = candidate([hp(80)]);
  writeBatchArtifacts(r, root);
  const id = r.manifest.batchId;
  const sha = "f".repeat(64);
  const empty = path.join(root, "absent");
  expect(() => readConfirmedSource(empty, id, sha)).toThrow();
  expect(fs.existsSync(empty)).toBe(false);
  expect(() => readConfirmedSource(root, id, sha)).toThrow(/Missing confirmation/);
  const receipt = submit(r).record!;
  for (const [key, expected] of [
    [id, sha],
    ["", receipt.manifestSha256],
    [id, ""],
    ["../" + id, receipt.manifestSha256],
  ] as const) {
    expect(() => readConfirmedSource(root, key, expected)).toThrow();
  }
  const validation = runCardPipeline({ rawRows: [hp(80)], scope });
  writeBatchArtifacts(validation, root);
  expect(() => readConfirmedSource(root, validation.manifest.batchId, sha)).toThrow();
  expect(store.getCurrentBatchId()).toBe(id);
});

it.each([false, "true", 1])(
  "CP04 refuses inconsistent 07 canHandoff=%j even with matching hashes",
  (value) => {
    const r = submit(candidate([hp(80)])).record!;
    const dir = artifactDirectory(root, r.batchId);
    function corrupt(name: string, change: (data: Record<string, unknown>) => void) {
      const file = path.join(dir, name),
        data = JSON.parse(fs.readFileSync(file, "utf8"));
      change(data);
      const bytes = JSON.stringify(data) + "\n";
      fs.writeFileSync(file, bytes);
      return createHash("sha256").update(bytes).digest("hex");
    }
    const name = "07-reconciliation-handoff.json";
    const report = corrupt(name, (data) => {
      data.canHandoff = value;
    });
    const sha = corrupt("01-batch-manifest.json", (data) => {
      (data.materials as Record<string, string>)[name] = report;
    });
    const db = new DatabaseSync(path.join(root, "handoffs.sqlite3"));
    try {
      db.prepare("UPDATE handoffs SET receipt=?, request_digest=? WHERE batch_id=?").run(
        JSON.stringify({ ...r, manifestSha256: sha }),
        digest(["normal", r.batchId, null, sha]),
        r.batchId,
      );
    } finally {
      db.close();
    }
    expect(() => readConfirmedSource(root, r.batchId, sha)).toThrow(/07-reconciliation/);
  },
);

it("CP01 rejects a forged rollback delta against the actual predecessor", () => {
  const one = submit(candidate([hp(80)])).record!;
  const two = submit(candidate([hp(90)], store.loadBatch(one.batchId)), "second").record!;
  const rollback = store.rollbackToBatch({
    handoffId: "restore",
    targetBatchId: one.batchId,
    expectedPredecessorBatchId: two.batchId,
    confirmedAt,
    review: { reviewer: "test", reason: "restore", targetDigest: one.manifestSha256 },
  }).record!;
  expect(rollback.changes.changedPrintIds).toEqual([readerRow().id]);
  const db = new DatabaseSync(path.join(root, "handoffs.sqlite3"));
  try {
    const forged = { ...rollback, changes: { ...rollback.changes, changedPrintIds: [] } };
    db.prepare("UPDATE handoffs SET receipt=? WHERE batch_id=?").run(
      JSON.stringify(forged),
      rollback.batchId,
    );
  } finally {
    db.close();
  }
  expect(() => readConfirmedSource(root, rollback.batchId, one.manifestSha256)).toThrow(
    /rollback evidence/,
  );
  expect(readConfirmedSource(root, one.batchId, one.manifestSha256).receipt).toEqual(one);
});

it.each(["reviewer", "reason", "changes"] as const)(
  "CP03 normal receipt refuses tampered %s even with original material",
  (field) => {
    const receipt = submit(candidate([hp(80)])).record!;
    const forged = {
      ...receipt,
      [field]: field === "changes" ? { ...receipt.changes, addedPrintIds: [999] } : "other",
    };
    const db = new DatabaseSync(path.join(root, "handoffs.sqlite3"));
    try {
      db.prepare("UPDATE handoffs SET receipt=? WHERE batch_id=?").run(
        JSON.stringify(forged),
        receipt.batchId,
      );
    } finally {
      db.close();
    }
    expect(() => readConfirmedSource(root, receipt.batchId, receipt.manifestSha256)).toThrow(
      /confirmation evidence/,
    );
  },
);
