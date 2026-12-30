import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { authoringInput } from "../src/authoring.js";
import { deriveMembership } from "../src/membership.js";
import { authoringSchema } from "../src/membership-schema.js";

const root = resolve(import.meta.dirname, "../../..");
const script = resolve(root, "tools/format-policy/review/historical-eras.mjs");
interface Totals {
  id: string;
  total: number;
  physicalLegal: number;
  physicalUnknown: number;
  direct: number;
  witness: number;
  blocked: number;
  blockers: { printId: string; reason: string }[];
}
interface Preview {
  ready: boolean;
  results: {
    formatId: string;
    decks: Totals[];
    unique: Totals;
    poolDiff: { before: number; after: number; added: number[]; removed: number[] };
    retained?: unknown;
  }[];
}
test("full registry mounts all four historical eras and internal expanded format with all ten presets ready", () => {
  const proc = spawnSync(process.execPath, [script, "--require-ready"], { encoding: "utf8" });
  expect(proc.stderr).toBe("");
  expect(proc.status).toBe(0);
  const out = JSON.parse(proc.stdout) as Preview;
  expect(out.ready).toBe(true);
  const expected = new Map<string, [number, number, number]>([
    ["cs1-5c-lightning", [60, 0, 0]],
    ["cs1-5c-grass-metal", [60, 0, 0]],
    ["cs1-5c-mad-party", [60, 0, 0]],
    ["cs1-5c-gas-corviknight", [60, 0, 0]],
    ["lugia-vstar-historic", [49, 11, 0]],
    ["fusion-mew-historic", [46, 14, 0]],
    ["csve1c2-fusion", [60, 0, 0]],
    ["csve1c2-lightning", [60, 0, 0]],
    ["gardevoir-csv3c", [45, 15, 0]],
    ["lost-zone-box-csv3c", [47, 13, 0]],
  ]);
  const decks = out.results.flatMap((r) => r.decks);
  expect(decks.map((d) => d.id).sort()).toEqual([...expected.keys()].sort());
  for (const d of decks) {
    expect(d.total).toBe(60);
    expect(d.physicalLegal).toBe(0);
    expect(d.physicalUnknown).toBe(60);
    expect([d.direct, d.witness, d.blocked], d.id).toEqual(expected.get(d.id));
  }
  expect(out.results.find((r) => r.formatId === "era-csv3c")?.retained).toMatchObject({
    printId: "cn:16129",
    selectedForBuild: true,
    physicalEligibility: { verdict: "unknown" },
    practiceWitness: { physicalVerdict: "unknown" },
    admission: { reason: "reviewed_catalog_practice_reprint" },
  });
  const lugia = out.results.find((r) => r.formatId === "era-cs6ac-cs6bc")!;
  expect(lugia.unique.blockers).toEqual([]);
  expect(
    out.results.every((r) => r.poolDiff.removed.every((id) => !r.poolDiff.added.includes(id))),
  ).toBe(true);
  expect(
    out.results.map((r) => [
      r.formatId,
      r.poolDiff.before,
      r.poolDiff.after,
      r.poolDiff.added.length,
      r.poolDiff.removed.length,
    ]),
  ).toEqual([
    ["era-cs1.5c", 212, 212, 0, 0],
    ["era-cs6ac-cs6bc", 237, 237, 0, 0],
    ["era-csve1c2", 149, 149, 0, 0],
    ["era-csv3c", 157, 157, 0, 0],
  ]);

  const input = authoringSchema.parse(authoringInput(resolve(root, "content/source")));
  for (const id of ["era-cs1.5c", "era-cs6ac-cs6bc", "era-csve1c2", "era-csv3c"] as const) {
    expect(input.formats.find((f) => f.id === id)?.membership.kind).toBe("source-policy");
  }
  const expanded = input.formats.find((f) => f.id === "expanded");
  expect(expanded).toMatchObject({
    id: "expanded",
    audience: "internal",
    membership: {
      kind: "source-policy",
      policyId: "cn-expanded-official",
      revision: "cn-20261116-r2",
      asOf: "2026-11-16",
      mode: "practice",
    },
  });
  const compiled = deriveMembership(input, false).body.formats;
  expect(compiled.find((f) => f.id === "expanded")?.playablePrintIds).toHaveLength(31);
});

test("cross-gameplay substitution fails before evaluation even with approved facts at both ends", () => {
  const x = authoringSchema.parse(authoringInput(resolve(root, "content/source")));
  const f = x.formats.find((v) => v.id === "era-csv3c")!,
    p = x.eligibility.policies.find((v) => v.id === "dojo-source-era-csv3c")!;
  f.membership = {
    kind: "source-policy",
    policyId: p.id,
    revision: p.revision,
    asOf: p.window.from,
    mode: "practice",
  };
  const link = p.practiceReprints[0]!;
  const wrong = x.eligibility.facts.find((v) => v.printId === "cn:9432")!;
  link.witness = { key: wrong.facts.key, revision: wrong.facts.revision };
  expect(() => deriveMembership({ ...x, formats: [f] })).toThrow(/REPRINT_GAMEPLAY_MISMATCH/);
});
