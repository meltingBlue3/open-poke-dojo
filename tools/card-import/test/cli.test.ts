import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { attestedFixture, readerRow } from "./decision-fixtures.js";

let dir: string;
let out: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "dojo-cli-"));
  out = join(dir, "handoffs");
  return () => rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

function source(hp: number) {
  const original = readerRow();
  const row = {
    ...original,
    detail_json: JSON.stringify({ ...JSON.parse(original.detail_json!), hp }),
  };
  const db = join(dir, hp + ".sqlite3");
  const scope = join(dir, hp + ".json");
  const sqlite = new DatabaseSync(db);
  try {
    sqlite.exec(
      "CREATE TABLE cards(id INTEGER PRIMARY KEY, name, yoren_code, card_type, commodity_code, image_url, cdn_image_url, list_json, detail_json, updated_at, local_image_path)",
    );
    sqlite
      .prepare("INSERT INTO cards VALUES(?,?,?,?,?,?,?,?,?,?,?)")
      .run(
        row.id,
        row.name,
        row.yoren_code,
        row.card_type,
        row.commodity_code,
        row.image_url,
        row.cdn_image_url,
        row.list_json,
        row.detail_json,
        row.updated_at,
        row.local_image_path,
      );
  } finally {
    sqlite.close();
  }
  const declaration = attestedFixture(
    {
      sourceSystem: "fixture",
      dataset: "cards",
      region: "CN",
      language: "zh-CN",
      scopeKind: "full_snapshot",
      completeCredential: true,
      effectiveAt: "2026-12-16T00:00:00Z",
    },
    [row],
  );
  writeFileSync(scope, JSON.stringify(declaration));
  return { db, scope, args: ["--db", db, "--scope", scope] };
}

function cli(...args: string[]) {
  return runCli(args);
}

function runCli(args: string[], preload?: string) {
  const imports = preload ? ["--import", pathToFileURL(preload).href] : [];
  return new Promise<{ code: number; stdout: string; stderr: string }>((done, reject) => {
    execFile(
      process.execPath,
      [...imports, "--import", "tsx", "src/cli.ts", "--out", out, ...args],
      { cwd: resolve(import.meta.dirname, ".."), timeout: 20000, encoding: "utf8" },
      (error, stdout, stderr) => {
        const code = error ? error.code : 0;
        if (typeof code !== "number") return reject(error);
        done({ code, stdout, stderr });
      },
    );
  });
}

async function success(...args: string[]) {
  const result = await cli(...args);
  expect(result.code, result.stderr).toBe(0);
  return result.stdout;
}

async function failure(...args: string[]) {
  const result = await cli(...args);
  expect(result.code, result.stdout).not.toBe(0);
}

async function status() {
  return JSON.parse(await success("--status")) as {
    currentBatchId: string | null;
    history: { handoffId: string; batchId: string; manifestSha256: string }[];
    pending: { handoffId: string; batchId: string }[];
  };
}

function materials(batchId: string) {
  const folder = join(out, "candidates", batchId);
  const files = readdirSync(folder).sort();
  expect(files).toHaveLength(7);
  return files.map((file) => [file, readFileSync(join(folder, file), "utf8")]);
}

describe("card-import CLI across processes", () => {
  it("rejects missing or mismatched evidence, unknown flags and missing option values", async () => {
    const a = source(120);
    const b = source(130);
    await failure("--db", a.db, "--handoff-id", "missing");
    await failure("--db", a.db, "--scope", b.scope, "--handoff-id", "mismatch");
    const reports = join(out, "diagnostics");
    const report = JSON.parse(readFileSync(join(reports, readdirSync(reports)[0]!), "utf8"));
    expect(report.status).toBe("rejected");
    expect(report.gates[0].blockers).toContain("source_attestation_mismatch");
    await failure(...a.args, "--handoff-id", "typo", "--validaton-only");
    await failure(...a.args, "--handoff-id", "bad-value", "--verify-09");
    expect(await status()).toMatchObject({ currentBatchId: null, history: [], pending: [] });
  });

  it("keeps failed reruns and validation writes away from the confirmed seven files", async () => {
    const a = source(120);
    const bytes = readFileSync(a.db);
    await success(...a.args, "--handoff-id", "base");
    const before = await status();
    const saved = materials(before.currentBatchId!);
    const matrix = join(dir, "invalid.json");
    writeFileSync(matrix, "{}");
    await failure(...a.args, "--handoff-id", "base", "--verify-09", matrix);
    await success("--db", a.db, "--validation-only");
    expect(readdirSync(join(out, "validation"))).toHaveLength(1);
    expect(await status()).toEqual(before);
    expect(materials(before.currentBatchId!)).toEqual(saved);
    expect(readFileSync(a.db)).toEqual(bytes);
  });

  it("recovers an already staged candidate after exit before the handoff transaction", async () => {
    await success(...source(120).args, "--handoff-id", "base");
    const before = await status();
    const base = before.currentBatchId!;
    const args = [...source(130).args, "--handoff-id", "recover", "--predecessor", base];
    const preload = join(dir, "exit-after-rename.mjs");
    // Only this child exits, after the actual directory rename, without unwinding the call stack.
    writeFileSync(
      preload,
      `
      import fs from "node:fs";
      import path from "node:path";
      const rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        rename(from, to);
        if (path.dirname(to) === ${JSON.stringify(join(out, "candidates"))} &&
            path.basename(from).startsWith(".pending-") && path.basename(to).startsWith("batch-")) {
          process.exit(73);
        }
      };
    `,
    );
    const interrupted = await runCli(args, preload);
    expect(interrupted.code, interrupted.stderr).toBe(73);
    const staged = readdirSync(join(out, "candidates")).filter((id) => id !== base);
    expect(staged).toHaveLength(1);
    const candidate = staged[0]!;
    const files = materials(candidate);
    expect(await status()).toEqual(before);
    expect(await success("--read", base)).toContain(base);
    await failure("--read", candidate);

    expect(await success(...args)).toContain("confirmed");
    expect(await success(...args)).toContain("idempotent_replay");
    const after = await status();
    const receipt = expect.objectContaining({ handoffId: "recover", batchId: candidate });
    expect(after.currentBatchId).toBe(candidate);
    expect(after.history).toEqual([...before.history, receipt]);
    expect(after.pending).toEqual([...before.pending, receipt]);
    expect(materials(candidate)).toEqual(files);
  });
  it("recovers a lost response, rejects ID reuse and persists notification acknowledgements", async () => {
    const args = [...source(120).args, "--handoff-id", "first"];
    expect(await success(...args)).toContain("confirmed");
    const before = await status();
    expect(before.pending).toMatchObject([{ handoffId: "first", batchId: before.currentBatchId }]);
    expect(await success(...args)).toContain("idempotent_replay");
    await failure(
      ...source(130).args,
      "--handoff-id",
      "first",
      "--predecessor",
      before.currentBatchId!,
    );
    expect(await status()).toEqual(before);
    await success("--ack", "first");
    expect(await success(...args)).toContain("idempotent_replay");
    expect(await status()).toEqual({ ...before, pending: [] });
  });

  it("checks the reviewed digest and restores the target as a new readable revision", async () => {
    await success(...source(120).args, "--handoff-id", "original");
    const target = (await status()).history[0]!;
    await success(...source(130).args, "--handoff-id", "update", "--predecessor", target.batchId);
    const before = await status();
    const current = before.currentBatchId!;
    const args = [
      "--rollback",
      target.batchId,
      "--predecessor",
      current,
      "--reviewer",
      "test",
      "--reason",
      "restore reviewed material",
      "--handoff-id",
      "restore",
      "--target-digest",
    ];
    await failure(...args, before.history[1]!.manifestSha256);
    expect(await status()).toEqual(before);
    expect(await success(...args, target.manifestSha256)).toContain("confirmed");
    const after = await status();
    const restored = after.currentBatchId!;
    expect([target.batchId, current]).not.toContain(restored);
    expect(after.history).toHaveLength(3);
    expect(after.history[2]).toMatchObject({
      handoffId: "restore",
      batchId: restored,
      manifestSha256: target.manifestSha256,
      kind: "rollback",
      predecessorBatchId: current,
      restoredBatchId: target.batchId,
    });
    for (const id of [target.batchId, current, restored]) {
      expect(await success("--read", id)).toContain(id);
    }
  });
  it("admits only one of two concurrent successors and retains the original reader's files", async () => {
    await success(...source(120).args, "--handoff-id", "base");
    const before = await status();
    const base = before.currentBatchId!;
    const saved = materials(base);
    const plans = [130, 140].map((hp) => [
      ...source(hp).args,
      "--handoff-id",
      "next-" + hp,
      "--predecessor",
      base,
    ]);
    const [results, reader] = await Promise.all([
      Promise.all(plans.map((args) => cli(...args))),
      status().then((state) => ({ state, files: materials(state.currentBatchId!) })),
    ]);
    const wins = results.filter((result) => result.code === 0);
    expect(wins, JSON.stringify(results)).toHaveLength(1);
    expect(wins[0]!.stdout).toContain("confirmed");
    const after = await status();
    expect(after.currentBatchId).not.toBe(base);
    expect(after.history).toHaveLength(2);
    expect(after.pending).toHaveLength(2);
    const latest = materials(after.currentBatchId!);
    expect(latest).not.toEqual(saved);
    expect(reader).toEqual(
      reader.state.currentBatchId === base
        ? { state: before, files: saved }
        : { state: after, files: latest },
    );
    expect(materials(base)).toEqual(saved);
    await failure(...plans[results.findIndex((result) => result.code !== 0)]!);
    expect(await status()).toEqual(after);
  });
});
