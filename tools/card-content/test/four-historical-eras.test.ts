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
  results: { formatId: string; decks: Totals[]; unique: Totals; retained?: unknown }[];
}
test("full registry, all ten real decks; a green regression test is NOT permission to mount a blocked era", () => {
  const proc = spawnSync(process.execPath, [script, "--require-ready"], { encoding: "utf8" });
  expect(proc.stderr).toBe("");
  expect(proc.status).toBe(1);
  const out = JSON.parse(proc.stdout) as Preview;
  expect(out.ready).toBe(false);
  const expected = new Map<string, [number, number, number]>([
    ["cs1-5c-lightning", [27, 0, 33]],
    ["cs1-5c-grass-metal", [28, 0, 32]],
    ["cs1-5c-mad-party", [16, 0, 44]],
    ["cs1-5c-gas-corviknight", [22, 0, 38]],
    ["lugia-vstar-historic", [43, 6, 11]],
    ["fusion-mew-historic", [46, 7, 7]],
    ["csve1c2-fusion", [60, 0, 0]],
    ["csve1c2-lightning", [60, 0, 0]],
    ["gardevoir-csv3c", [44, 15, 1]],
    ["lost-zone-box-csv3c", [45, 13, 2]],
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
  expect(
    lugia.unique.blockers
      .filter((b) => b.reason === "before_practice_product_sale")
      .map((b) => b.printId)
      .sort((a, b) => a - b),
  ).toEqual([11943, 21732, 21843]);
  expect(out.results.find((r) => r.formatId === "era-csv3c")!.unique.blockers).toMatchObject([
    { printId: 12785, reason: "ambiguous_print_identity" },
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
