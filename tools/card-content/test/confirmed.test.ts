import { runContentCli } from "./process.js";
import { confirm } from "./confirmed-fixture.js";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { simulatedRelease } from "./release-fixture.js";
import {
  parseRelease,
  digestContent,
  parseCandidate,
  describeCandidate,
  canonicalBytes,
  materializeVerificationBundle,
} from "@open-poke-dojo/cards";
import { freezeCandidate, sha256 } from "../src/index.js";
import { writeCandidate } from "../src/files.js";

test("CP03/05/06 offline intake binds one verified receipt, isolates a missing retreat and preserves exact members", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-intake-"));
  try {
    const { batchId, manifestSha256 } = confirm(dir);
    const args = [
      "--store",
      dir,
      "--confirmed-batch",
      batchId,
      "--manifest-sha256",
      manifestSha256,
    ];

    const inspect = await runContentCli(
      dir,
      "inspect-source",
      ...args,
      "--prints",
      "1,209,881,13927",
    );
    expect(inspect.status, inspect.stderr).toBe(0);
    const parsed = JSON.parse(inspect.stdout);
    expect(
      parsed.prints.map((p: { slots: { memberId: string }[] }) => p.slots[0]?.memberId).slice(0, 3),
    ).toEqual(["B01", "D0033", "T0297.2"]);
    expect(parsed.prints[3]).toMatchObject({
      printId: 13927,
      availability: "review_or_reject_only",
      sourceRecordSha256: null,
    });
    expect(parsed.prints[3].missing).toContain("detail.retreatCost");
    expect(parsed.prints[3].fields).not.toHaveProperty(["detail.retreatCost"]);
    expect(parsed.prints[1].fields["detail.retreatCost"]).toMatchObject({
      state: "present",
      raw: 1,
    });
    expect(parsed.prints[2].fields["detail.ruleText"].raw).toContain(
      "|在自己的回合可以使用任意张物品卡。",
    );
    const spec = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../examples/authoring.json"), "utf8"),
    );
    spec.identity.purpose = "formal";
    spec.identity.packageSeries = "isolated-test";
    for (const [i, e] of spec.entries.entries()) {
      expect(parsed.prints[i].sourceRecordSha256, JSON.stringify(parsed.prints[i])).toMatch(
        /^[a-f0-9]{64}$/u,
      );
      e.sourceRecordSha256 = parsed.prints[i].sourceRecordSha256;
    }
    const source = {
      kind: "confirmed" as const,
      store: dir,
      confirmedBatchId: batchId,
      expectedManifestSha256: manifestSha256,
    };
    const authoring = new TextEncoder().encode(JSON.stringify(spec));
    const files = freezeCandidate({ source, authoring });
    const candidate = parseCandidate(files, sha256);
    const input = join(dir, "reviewed.json");
    const output = join(dir, "frozen");
    writeFileSync(input, authoring);
    const freeze = await runContentCli(
      dir,
      "freeze",
      ...args,
      "--authoring",
      input,
      "--out",
      output,
    );
    expect(freeze.status, freeze.stderr).toBe(0);
    expect(JSON.parse(freeze.stdout)).toMatchObject({
      purpose: "formal",
      sourceBatchId: batchId,
      candidateDigest: candidate.header.candidateDigest,
      prints: 3,
    });
    for (const [file, bytes] of Object.entries(files)) {
      expect(readFileSync(join(output, file)).equals(bytes)).toBe(true);
    }
    const sampleFile = (file: string) =>
      readFileSync(resolve(import.meta.dirname, "../examples", file));
    const sampleDir = join(dir, "fixture");
    const comparisonDir = join(dir, "comparison");
    const sample = writeCandidate(
      sampleDir,
      freezeCandidate({
        authoring: sampleFile("authoring.json"),
        source: { kind: "fixture", bytes: sampleFile("source.json") },
      }),
    );
    const compared = await runContentCli(
      dir,
      "compare",
      "--from-dir",
      sampleDir,
      "--from-digest",
      sample.header.candidateDigest,
      "--to-dir",
      output,
      "--to-digest",
      candidate.header.candidateDigest,
      "--out",
      comparisonDir,
    );
    expect(compared.status, compared.stderr).toBe(0);
    const comparison = JSON.parse(readFileSync(join(comparisonDir, "comparison.json"), "utf8"));
    const { receiptSha256, materials } = candidate.ledger.confirmation!;
    expect(comparison.differences.confirmation).toEqual({
      from: null,
      to: { receiptSha256, materials },
    });
    expect(
      comparison.changes.map((c: { kind: string; printId: number }) => [c.kind, c.printId]),
    ).toEqual(
      [1, 209, 881].flatMap((id) => [
        ["removed", id],
        ["added", id],
      ]),
    );
    expect(() => materializeVerificationBundle(files, sha256)).toThrow();
    const verification = [
      "verify",
      "--candidate-digest",
      candidate.header.candidateDigest,
      "--dir",
      output,
      "--run-id",
      "confirmed-test",
      "--operator",
      "isolated-reviewer",
      "--out",
      join(dir, "evidence"),
    ];
    const missing = await runContentCli(dir, ...verification);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("--store");
    const checked = await runContentCli(dir, ...verification, ...args);
    expect(checked.status, checked.stderr + " " + checked.stdout).toBe(0);
    expect(JSON.parse(checked.stdout)).toMatchObject({
      purpose: "formal",
      planned: 7,
      passed: 7,
      authorization: "not_checked",
    });
    const pair = JSON.parse(
      readFileSync(resolve(import.meta.dirname, "../examples/pair.json"), "utf8"),
    );
    pair.A.catalogNamespace = pair.B.catalogNamespace = candidate.execution.catalogNamespace;
    const pairFile = join(dir, "pair.json");
    writeFileSync(pairFile, JSON.stringify(pair));
    const assessmentArgs = [
      "assess-pair",
      "--dir",
      output,
      "--candidate-digest",
      candidate.header.candidateDigest,
      "--evidence",
      join(dir, "evidence"),
      "--evidence-digest",
      JSON.parse(checked.stdout).evidenceDigest,
      "--decks",
      pairFile,
      "--out",
      join(dir, "pair-reviewed"),
    ];
    const missingLocator = await runContentCli(dir, ...assessmentArgs);
    expect(missingLocator.status).toBe(1);
    expect(missingLocator.stderr).toContain("--store");
    const assessment = await runContentCli(dir, ...assessmentArgs, ...args);
    expect(assessment.status, assessment.stderr).toBe(0);
    expect(JSON.parse(assessment.stdout)).toMatchObject({
      eligible: true,
      authorization: "not_checked",
    });
    const stale = await runContentCli(
      dir,
      "check-evidence",
      "--candidate-digest",
      candidate.header.candidateDigest,
      "--dir",
      output,
      "--evidence",
      join(dir, "evidence"),
      "--evidence-digest",
      JSON.parse(checked.stdout).evidenceDigest,
      ...args.slice(0, -1),
      "0".repeat(64),
    );
    expect(stale.status).toBe(1);
    const { report, decision } = simulatedRelease(candidate);
    const readRelease = (e: unknown, d: unknown) =>
      parseRelease(files, canonicalBytes(e), canonicalBytes(d), sha256);
    expect(readRelease(report, decision)).toMatchObject({
      authorization: "not_checked",
      allPassed: true,
    });
    expect(() =>
      readRelease(report, {
        ...decision,
        approvedScope: { ...decision.approvedScope, modes: ["online_matchmaking"] },
      }),
    ).toThrow(/scope/);
    const [first, ...rest] = report.results;
    const blocked = {
      ...report,
      results: [
        {
          ...first,
          status: "blocked",
          firstDifference: "visibility",
          assertions: { ...first!.assertions, visibility: "blocked" },
        },
        ...rest,
      ],
    };
    expect(() =>
      readRelease(blocked, {
        ...decision,
        evidenceDigest: digestContent("evidence", blocked, sha256),
      }),
    ).toThrow(/Missing evidence/);
    for (const key of ["namespace", "predecessor", "restored", "snapshot"]) {
      const ledger = structuredClone(candidate.ledger);
      const execution = structuredClone(candidate.execution);
      if (ledger.origin.kind !== "confirmed") throw Error("missing receipt");
      if (key === "namespace")
        ledger.origin.catalogNamespace = execution.catalogNamespace = "source/unrelated";
      if (key === "predecessor") ledger.confirmation!.predecessorBatchId = "bogus";
      if (key === "restored") ledger.confirmation!.restoredBatchId = "bogus";
      if (key === "snapshot") ledger.origin.sourceSnapshotId = "unknown";
      const cover = describeCandidate(
        candidate.candidate.body.identity,
        ledger,
        execution,
        candidate.plan,
        sha256,
      );
      expect(
        () =>
          parseCandidate(
            {
              ...files,
              "ledger/index.json": canonicalBytes(ledger),
              "execution/content.json": canonicalBytes(execution),
              "candidate.json": canonicalBytes(cover),
            },
            sha256,
          ),
        key,
      ).toThrow();
    }
    expect(candidate.header).toMatchObject({ purpose: "formal", sourceBatchId: batchId });
    expect(candidate.ledger.origin).toMatchObject({
      kind: "confirmed",
      handoffId: "test-intake",
      manifestSha256,
    });
    expect(candidate.ledger.records[2]!.source.rawText).toContain("任意张物品卡");
    expect(Object.keys(candidate.ledger.confirmation!.materials)).toHaveLength(6);
    expect(() =>
      freezeCandidate({ source: { ...source, expectedManifestSha256: "0".repeat(64) }, authoring }),
    ).toThrow();
    spec.entries[1].printId = 13927;
    expect(() =>
      freezeCandidate({ source, authoring: new TextEncoder().encode(JSON.stringify(spec)) }),
    ).toThrow(/13927/);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}, 120000);
