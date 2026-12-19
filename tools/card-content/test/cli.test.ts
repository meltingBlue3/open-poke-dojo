import { runContentCli as run } from "./process.js";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { candidatePaths } from "@open-poke-dojo/cards";

test("CP13 separate processes produce the same files regardless of directory, input key and set order", async () => {
  const a = mkdtempSync(join(tmpdir(), "opd-freeze-a-"));
  const b = mkdtempSync(join(tmpdir(), "opd-freeze-b-"));
  try {
    const results = await Promise.all(
      [a, b].map(async (dir, i) => {
        for (const name of ["authoring", "source"]) {
          const data = JSON.parse(
            readFileSync(resolve(import.meta.dirname, "../examples", name + ".json"), "utf8"),
          );
          if (i) {
            data.entries?.reverse();
            data.plan?.cases.reverse();
            data.prints?.reverse();
          }
          writeFileSync(
            join(dir, name),
            JSON.stringify(
              i ? Object.fromEntries(Object.entries(data).reverse()) : data,
              null,
              i ? 2 : 0,
            ),
          );
        }
        const args = [
          "freeze",
          "--authoring",
          "authoring",
          "--fixture",
          "source",
          "--out",
          "version",
        ];
        const result = await run(dir, ...args);
        expect(result.status, result.stderr).toBe(0);
        const report = JSON.parse(result.stdout);
        expect(report).toMatchObject({
          operation: "freeze",
          purpose: "validation_only",
          prints: 3,
        });
        expect((await run(dir, ...args)).status).not.toBe(0);
        const check = await run(dir, "check", "--dir", "version");
        expect(check.status, check.stderr).toBe(0);
        expect(JSON.parse(check.stdout).candidateDigest).toBe(report.candidateDigest);
        const content = candidatePaths.map((p) => readFileSync(join(dir, "version", p)));
        writeFileSync(join(dir, "version", "extra.json"), "{}");
        expect((await run(dir, "check", "--dir", "version")).status).not.toBe(0);
        return content;
      }),
    );
    expect(results[1]).toEqual(results[0]);
  } finally {
    for (const dir of [a, b]) rmSync(dir, { force: true, recursive: true, maxRetries: 3 });
  }
});

test("CP17/28/31 CLI replays evidence across processes before producing private, closed material", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-evidence-"));
  const sample = (name: string) => resolve(import.meta.dirname, "../examples/" + name + ".json");
  try {
    const build = await run(
      dir,
      "freeze",
      "--authoring",
      sample("authoring"),
      "--fixture",
      sample("source"),
      "--out",
      "candidate",
    );
    expect(build.status, build.stderr).toBe(0);
    const digest = JSON.parse(build.stdout).candidateDigest;
    const args = ["--dir", "candidate", "--candidate-digest", digest];
    const verified = await run(
      dir,
      "verify",
      ...args,
      "--operator",
      "test",
      "--run-id",
      "isolated",
      "--out",
      "verified",
    );
    expect(verified.status, verified.stderr).toBe(0);
    expect(JSON.parse(verified.stdout)).toMatchObject({
      operation: "verify",
      allPassed: true,
      planned: 7,
      passed: 7,
      incomplete: 0,
      coverage: { requiredSlots: 3, verifiedSlots: 3, names: 3, legacyStatus: "not_run" },
      authorization: "not_checked",
    });
    const savedFiles = JSON.parse(readFileSync(join(dir, "verified", "files.json"), "utf8"));
    expect(savedFiles.coverage).toEqual(JSON.parse(verified.stdout).coverage);
    const pin = JSON.parse(verified.stdout).evidenceDigest;
    const evidence = [...args, "--evidence", "verified", "--evidence-digest", pin];
    // Publishing an output under either input would invalidate its immutable file set.
    for (const output of ["candidate/ledger/nested/new", "verified/attachments/new"]) {
      const nested = await run(
        dir,
        "assess-pair",
        ...evidence,
        "--decks",
        sample("pair"),
        "--out",
        output,
      );
      expect(nested.status, nested.stderr).toBe(1);
      expect(nested.stderr).toContain("outside input");
    }
    const checked = await run(dir, "check-evidence", ...evidence);
    expect(checked.status, checked.stderr).toBe(0);
    expect(JSON.parse(checked.stdout)).toMatchObject({ evidenceDigest: pin, allPassed: true });
    const pair = await run(
      dir,
      "assess-pair",
      ...evidence,
      "--decks",
      sample("pair"),
      "--out",
      "private",
    );
    expect(pair.status, pair.stderr).toBe(0);
    expect(JSON.parse(pair.stdout)).toEqual({
      schemaVersion: 1,
      operation: "assess-pair",
      authorization: "not_checked",
      eligible: true,
      code: "ELIGIBLE",
    });
    const result = JSON.parse(readFileSync(join(dir, "private", "assessment.json"), "utf8"));
    expect(result).toMatchObject({
      candidateDigest: digest,
      evidenceDigest: pin,
      authorization: "not_checked",
      assessment: { eligible: true },
      bundleDigest: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
    expect(result.assessment.copies.length).toBe(120);
    expect(result.assessment.bundle.rules.strictCombinationAdmission).toBe(true);
    expect(result.positions.map((p: { slotId: string }) => p.slotId)).toEqual([
      "slot.bite",
      "slot.provide",
    ]);
    expect(Object.keys(result.assessment.bundle.content.prints)).toEqual(["1", "209"]);
    const blocked = JSON.parse(readFileSync(sample("pair"), "utf8"));
    blocked.B.cards[0].printId = 99999;
    writeFileSync(join(dir, "unsupported"), JSON.stringify(blocked));
    const denied = await run(
      dir,
      "assess-pair",
      ...evidence,
      "--decks",
      "unsupported",
      "--out",
      "refused",
    );
    expect(denied.status, denied.stderr).toBe(2);
    expect(JSON.parse(denied.stdout)).toEqual({
      schemaVersion: 1,
      operation: "assess-pair",
      authorization: "not_checked",
      eligible: false,
      code: "PAIR_UNAVAILABLE",
    });
    expect(
      JSON.parse(readFileSync(join(dir, "refused", "assessment.json"), "utf8")).assessment,
    ).not.toHaveProperty("bundle");
    writeFileSync(join(dir, "verified", "unexpected"), "{}");
    expect((await run(dir, "check-evidence", ...evidence)).status).toBe(1);
  } finally {
    rmSync(dir, { force: true, recursive: true, maxRetries: 3 });
  }
}, 120000);
