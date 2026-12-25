// Run this generated scaffold from the project root after pnpm build.
// Checks isolated payment and unmodified damage with the project's real rule primitives.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const engine = await import(pathToFileURL(resolve("packages/engine/dist/index.js")).href);
const { matchEnergy, calculateDamage } = engine;
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
for (const row of read("review.json").prints) {
  assert.equal(row.file, "print-" + row.printId + ".draft.json");
  assert.ok(Number.isSafeInteger(row.printId) && row.printId > 0);
  const shard = read(row.file);
  assert.equal(shard.prints[0].printId, row.printId);
  const def = shard.revisions[0].definition;
  assert.equal(def.definitionId, row.definitionId);
  const checkEffectCase =
    row.family === "simple_attack_effects"
      ? (await import("./effect-cases.mjs")).checkEffectCase
      : undefined;
  for (const [i, scenario] of row.testCases.entries())
    test(def.definitionId + " / " + (i + 1), () => {
      const { given, when, then } = scenario;
      if (row.family === "basic_energy") {
        assert.equal(def.category, "energy");
        assert.equal(def.basic, true);
        assert.deepEqual(def.provides, row.parameters.provides);
        const units = Array.from({ length: given.attachedDraftCopies }, () =>
          def.provides.map((c) => [c]),
        ).flat();
        assert.equal(matchEnergy(when.cost, units) !== null, then.payable);
      } else {
        assert.ok(row.family === "textless_fixed_damage" || checkEffectCase);
        assert.equal(def.category, "pokemon");
        const attack = def.attacks.find((a) => a.id === when.attack);
        assert.ok(attack);
        const slot = row.attackAssignments.find((a) => a.id === attack.id)?.sourceSlot;
        const expected = row.parameters.attacks.find((a) => a.sourceSlot === slot);
        assert.ok(expected);
        assert.deepEqual(attack.cost, expected.cost);
        assert.equal(
          matchEnergy(
            attack.cost,
            given.attachedBasicUnits.map((c) => [c]),
          ) !== null,
          then.legal,
        );
        if (then.legal) assert.equal(calculateDamage({ base: attack.damage }).D6, then.damage);
        if (checkEffectCase) checkEffectCase(engine, def, attack, scenario, expected.template);
      }
    });
}
