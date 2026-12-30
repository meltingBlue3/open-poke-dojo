import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildPackage, normalizeHistoricalPackage, readPackage } from "../src/index.js";
import { definition, effectNode } from "../src/package/definition.js";
import { ability, attack } from "../src/package/schema-slots.js";

const id = "test.multiple";
const params = { enabled: true, amount: 20, label: "private-parameter" };
const card = {
  category: "energy",
  name: "Energy",
  gameplayId: "energy",
  definitionId: "energy.1",
  basic: true,
  provides: [1],
};
const slot = { id: "slot", name: "Slot" };
const move = { ...slot, damage: 10, cost: [] };

test("bench copies require at least one valid filter", () => {
  const predicate = { kind: "namePrefix", value: "N的" };
  const parse = (copy: unknown) => attack.safeParse({ ...move, damage: 0, copy }).success;
  expect(parse({ from: "bench" })).toBe(false);
  expect(parse({ from: "opponent", predicate })).toBe(false);
  expect(parse({ from: "bench", predicate })).toBe(true);
  expect(parse({ from: "bench", trait: "ex", predicate })).toBe(true);
});

test("cards, abilities and attacks share bounded scalar parameters with behavior steps", () => {
  const sixteen = Object.fromEntries(Array.from({ length: 16 }, (_, i) => ["k" + i, i]));
  for (const [schema, base] of [
    [definition, card],
    [attack, move],
    [ability, slot],
  ] as const) {
    for (const script of [id, { id }, { id, params }, { id, params: sixteen }])
      expect(schema.parse({ ...base, script })).toEqual({ ...base, script });
    for (const script of [
      "verify.x",
      "bad id",
      {},
      { id: "verify.x" },
      { id: "constructor" },
      { id, extra: true },
      null,
    ])
      expect(schema.safeParse({ ...base, script }).success).toBe(false);
    for (const invalid of [
      null,
      [],
      { ...sixteen, extra: true },
      { k: [] },
      { k: {} },
      { k: Infinity },
      { k: "x".repeat(161) },
      { "bad key": 1 },
    ]) {
      const script = { id, params: invalid };
      expect(schema.safeParse({ ...base, script }).success).toBe(false);
      expect(effectNode.safeParse({ kind: "behavior", ...script }).success).toBe(false);
    }
  }
});

test("V3 keeps parameterized definitions frozen and only projects the ability ID on public faces", () => {
  const sample = JSON.parse(
    readFileSync(new URL("../../../content/packages/sample-1.json", import.meta.url), "utf8"),
  );
  Object.assign(sample, normalizeHistoricalPackage(sample));
  delete sample.schemaVersion;
  delete sample.sha256;
  const mon = sample.revisions[1].definition;
  mon.script = { id, params };
  mon.attacks[0].script = { id, params: { amount: 10 } };
  mon.abilities = [{ ...slot, script: { id, params: { label: params.label } } }];
  const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  const profile = readPackage(buildPackage(sample, sha), sha).profiles.standard!;
  const loaded = profile.content.definitions.eevee!;
  expect(loaded).toEqual(mon);
  expect(Object.isFrozen(loaded.script)).toBe(true);
  expect(profile.catalog["cn:209"]!.abilitiesSummary).toMatchObject([{ behavior: id }]);
  expect(JSON.stringify(profile.catalog)).not.toContain(params.label);
});
