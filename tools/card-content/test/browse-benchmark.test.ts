import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "vitest";

test("production query benchmark walks a 21,696-row synthetic index and preserves a frozen opening", () => {
  const root = resolve(import.meta.dirname, "../../..");
  const result = spawnSync(
    process.execPath,
    [
      "scripts/benchmark-card-browse.mjs",
      "--package",
      "content/packages/cn-multi-7.3-d.json",
      "--synthetic",
    ],
    { cwd: root, encoding: "utf8", timeout: 120000 },
  );
  expect(result.status, result.stderr).toBe(0);
  const report = JSON.parse(result.stdout) as {
    source: string;
    tiers: {
      sourcePrints: number;
      visibleUnion: number;
      traversal: { pages: number; unique: number };
      bytes: { firstPage: { bytes: number }; manifest: { bytes: number }; maxPageRaw: number };
      frozenMirror: { bytes: number; sha256: string };
    }[];
  };
  expect(report.source).toBe("synthetic_growth_plus_package");
  expect(report.tiers.map((t) => t.sourcePrints)).toEqual([500, 2000, 21696]);
  for (const t of report.tiers) {
    expect(t.visibleUnion).toBe(t.sourcePrints);
    expect(t.traversal).toEqual({ unique: t.sourcePrints, pages: Math.ceil(t.sourcePrints / 48) });
    expect(t.bytes.manifest.bytes).toBeLessThan(8192);
    expect(t.bytes.firstPage.bytes).toBeLessThan(65536);
    expect(t.bytes.maxPageRaw).toBeLessThan(65536);
    expect(t.frozenMirror).toEqual(report.tiers[0]!.frozenMirror);
  }
}, 130_000);
