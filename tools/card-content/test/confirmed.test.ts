import { runContentCli } from "./process.js";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import {
  runCardPipeline,
  freezeSourceSnapshot,
  type RawCardRow,
} from "@open-poke-dojo/card-import";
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

// Isolated spec 13 round trip using a fabricated scope and the test extracts
// from matrix.test.ts. This store has no publishing authority.
function raw(id: number, name: string, cardType: string, fields: object): RawCardRow {
  const common = { id, cardType, yorenCode: String(id), commodityCode: "S" };
  return {
    id,
    name,
    card_type: cardType,
    yoren_code: String(id),
    commodity_code: "S",
    image_url: null,
    cdn_image_url: null,
    updated_at: null,
    local_image_path: null,
    list_json: JSON.stringify({ ...common, name }),
    detail_json: JSON.stringify({ ...common, cardName: name, ...fields }),
  };
}
const mon = {
  evolveText: "基础",
  hp: 60,
  attribute: "11",
  weaknessType: "6",
  weaknessFormula: "×2",
  regulationMarkText: "B",
  abilityItemList: [
    { abilityName: "啃咬", abilityText: "none", abilityCost: "11", abilityDamage: "20" },
  ],
};
const rows = [
  raw(1, "基本草能量", "3", { energyType: "1", energyTypeText: "基本能量" }),
  raw(209, "伊布", "1", { ...mon, retreatCost: 1 }),
  raw(881, "高级球", "2", {
    trainerType: "1",
    trainerTypeText: "物品",
    regulationMarkText: "A",
    ruleText:
      "这张卡牌，只有将自己的2张手牌放于弃牌区后才可使用。\n\n将自己牌库中的1张宝可梦，在给对手看过之后，加入手牌。并重洗牌库。|在自己的回合可以使用任意张物品卡。",
  }),
  raw(13927, "皮卡丘", "1", mon),
];

function confirm(dir: string) {
  const sqlitePath = join(dir, "source.sqlite3"),
    db = new DatabaseSync(sqlitePath);
  try {
    const keys = Object.keys(rows[0]!);
    db.exec("CREATE TABLE cards(" + keys.join(",") + ")");
    const insert = db.prepare("INSERT INTO cards VALUES(" + keys.map(() => "?").join(",") + ")");
    for (const row of rows) insert.run(...Object.values(row));
  } finally {
    db.close();
  }
  const matrix09Path = resolve(
    import.meta.dirname,
    "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
  );
  const coverage = {
    sourceSystem: "wishlab-sqlite",
    dataset: "cards",
    region: "CN",
    language: "zh-CN",
    scopeKind: "full_snapshot" as const,
    completeCredential: true,
    effectiveAt: "2026-12-15T00:00:00Z",
  };
  const { printIdsSha256, sevenColumnSha256 } = freezeSourceSnapshot(rows, coverage).digests;
  const scope = {
    ...coverage,
    attestation: {
      sourceRevision: "test",
      reviewedBy: "isolated-test",
      printCount: rows.length,
      printIdsSha256,
      sevenColumnSha256,
    },
  };
  const probe = runCardPipeline({ scope, sqlitePath, matrix09Path, purpose: "formal" });
  const scopeFile = join(dir, "scope.json");
  writeFileSync(
    scopeFile,
    JSON.stringify({
      ...scope,
      attestation: {
        ...scope.attestation,
        approvedMatrixDiffSha256: probe.verification.matrixDiffSha256,
      },
    }),
  );
  const cli = resolve(import.meta.dirname, "../../card-import/dist/cli.js");
  const result = spawnSync(
    process.execPath,
    [
      cli,
      "--db",
      sqlitePath,
      "--verify-09",
      matrix09Path,
      "--scope",
      scopeFile,
      "--out",
      dir,
      "--handoff-id",
      "test-intake",
    ],
    { encoding: "utf8" },
  );
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout) as { batchId: string; manifestSha256: string };
}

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
