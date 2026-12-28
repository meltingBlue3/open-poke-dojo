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
  blockers: { printId: number; reason: string }[];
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
test("full registry, all ten real decks; all presets ready without granting permission to mount", () => {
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
    printId: 16129,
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
    ["era-cs1.5c", 148, 153, 64, 59],
    ["era-cs6ac-cs6bc", 47, 178, 131, 0],
    ["era-csve1c2", 59, 139, 88, 8],
    ["era-csv3c", 48, 147, 99, 0],
  ]);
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
  const wrong = x.eligibility.facts.find((v) => v.printId === 9432)!;
  link.witness = { key: wrong.facts.key, revision: wrong.facts.revision };
  expect(() => deriveMembership({ ...x, formats: [f] })).toThrow(/REPRINT_GAMEPLAY_MISMATCH/);
});
