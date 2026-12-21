import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { runContentCli } from "./process.js";

const sample = resolve(import.meta.dirname, "../../../content/packages/sample-1.json");
const starter = resolve(import.meta.dirname, "../examples/starter.json");

test("one deterministic Git artifact, check digest and refuse accidental replacement", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-package-"));
  try {
    const args = ["build", "--input", starter, "--out", "v1.json"];
    const first = await runContentCli(cwd, ...args);
    expect(first.status, first.stderr).toBe(0);
    const bytes = readFileSync(join(cwd, "v1.json"), "utf8");
    expect(bytes).toBe(readFileSync(sample, "utf8"));
    const pkg = JSON.parse(bytes);
    expect(JSON.parse(first.stdout)).toEqual({ version: "sample-1", sha256: pkg.sha256 });
    expect(await runContentCli(cwd, ...args)).toEqual(first);
    expect(await runContentCli(cwd, "check", "--input", "v1.json")).toEqual(first);
    writeFileSync(join(cwd, "v1.json"), bytes.replace("sample-1", "sample-2"));
    const check = await runContentCli(cwd, "check", "--input", "v1.json");
    expect(check.status).toBe(1);
    expect(check.stderr).toContain("PACKAGE_DIGEST_MISMATCH");
    expect((await runContentCli(cwd, ...args)).status).toBe(1);
    expect(readFileSync(join(cwd, "v1.json"), "utf8")).toContain("sample-2");
    writeFileSync(join(cwd, "bad.json"), '{"cards":[],"cards":[]}');
    expect(
      (await runContentCli(cwd, "build", "--input", "bad.json", "--out", "bad.out")).stderr,
    ).toContain("duplicate key");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("builds one file per gameplay card without a second card index", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-author-"));
  try {
    const { cards, ...decks } = JSON.parse(readFileSync(starter, "utf8"));
    mkdirSync(join(cwd, "cards"));
    writeFileSync(join(cwd, "decks.json"), JSON.stringify(decks));
    for (const [i, card] of cards.reverse().entries())
      writeFileSync(join(cwd, "cards", i + ".json"), JSON.stringify(card));
    const build = () => runContentCli(cwd, "build", "--input", ".", "--out", "v1.json");
    const result = await build();
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(join(cwd, "v1.json"), "utf8")).toBe(readFileSync(sample, "utf8"));
    writeFileSync(join(cwd, "decks.json"), JSON.stringify({ ...decks, cards }));
    expect((await build()).stderr).toContain("decks.json");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("plays both seats to a natural result with deterministic replay and no state dump", async () => {
  const play = (...args: string[]) =>
    runContentCli(import.meta.dirname, "play", "--input", sample, ...args);
  const first = await play();
  expect(first.status, first.stderr).toBe(0);
  const { version, sha256, seed, games } = JSON.parse(first.stdout);
  expect({ version, sha256, seed }).toEqual({
    version: "sample-1",
    sha256: JSON.parse(readFileSync(sample, "utf8")).sha256,
    seed: 42,
  });
  expect(games).toEqual(
    [
      ["sample-plain", "sample-ball"],
      ["sample-ball", "sample-plain"],
    ].map(([A, B]) => ({
      A,
      B,
      turns: expect.any(Number),
      commits: expect.any(Number),
      winner: expect.stringMatching(/^[AB]$/u),
      reason: "ordinary",
      replay: "verified",
    })),
  );
  expect(await play("--a", "sample-plain", "--b", "sample-ball", "--seed", "42")).toEqual(first);
  expect((await play("--seed", "4294967296")).status).toBe(1);
  expect((await play("--a", "sample-plain")).status).toBe(1);
  expect((await play("--a", "sample-plain", "--b", "unknown")).status).toBe(1);
});

test("refuses a selected pending combination and still plays an unrelated pair", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-pending-"));
  try {
    const source = JSON.parse(readFileSync(starter, "utf8"));
    source.version = "expanded-test";
    source.format = "expanded";
    for (const preset of source.presets) preset.format = source.format;
    source.cards.push({
      prints: [{ printId: 90070 }],
      definition: {
        ...source.cards[1].definition,
        gameplayId: "extra",
        definitionId: "D9999",
        name: "验证用基础宝可梦",
        hp: 80,
      },
    });
    source.presets.push({
      ...source.presets[0],
      id: "other",
      cards: [
        { printId: 90070, count: 1 },
        { printId: 1, count: 59 },
      ],
    });
    // Neither deck contains both definitions on its own.
    source.unresolvedCombinations = [["D9999", "T0297.2"]];
    writeFileSync(join(cwd, "source.json"), JSON.stringify(source));
    const built = await runContentCli(cwd, "build", "--input", "source.json", "--out", "v1.json");
    expect(built.status, built.stderr).toBe(0);
    expect(JSON.parse(built.stdout).blockedPairs).toEqual(["sample-ball/other"]);
    const play = (...args: string[]) => runContentCli(cwd, "play", "--input", "v1.json", ...args);
    expect((await play()).status).toBe(1);
    const blocked = await play("--a", "sample-ball", "--b", "other");
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toContain("PAIR_UNAVAILABLE");
    const ok = await play("--a", "other", "--b", "sample-plain", "--seed", "0");
    expect(ok.status, ok.stderr).toBe(0);
    expect(JSON.parse(ok.stdout)).toMatchObject({
      seed: 0,
      games: [
        { A: "other", B: "sample-plain" },
        { A: "sample-plain", B: "other" },
      ],
    });
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
