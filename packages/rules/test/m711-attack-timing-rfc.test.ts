import { expect, it } from "vitest";
import { scriptId, queryEffectiveAbilities } from "@open-poke-dojo/engine";
import { basic, slot } from "./duel.js";
import { check, dummy, hit, testGame } from "./m71-fixture.js";
import { rulesPosition } from "../src/index.js";

// Explicit counterexamples: these fixtures are NOT playable release definitions.
it("16240: unconditional ignore.defenderEffects still pierces when the source Ability is suppressed", () => {
  const ability = slot("probe.piercing");
  const user = basic("Piercing probe", {
    ruleTags: ["ex"],
    abilities: [ability],
    attacks: [
      { id: "strike", name: "strike", cost: [], damage: 120, ignore: { defenderEffects: true } },
    ],
  });
  const rival = basic("Suppression + protection probe", {
    hp: 500,
    protections: { preventAttackDamage: true },
    abilities: [slot("suppress_box")],
  });
  const g = testGame(
    [user],
    [
      check((s, game) =>
        expect(
          queryEffectiveAbilities(rulesPosition(s, game.scripts), s.players.A.active!),
        ).toHaveLength(0),
      ),
      hit("strike"),
    ],
    { B: [rival], scripts: [{ id: scriptId(ability.script)! }] },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(12);
});

it("17444: emulating A5 bench attack damage with counters breaches the Tera damage protection", () => {
  const user = basic("Bench damage/counter probe", {
    attacks: [
      {
        id: "strike",
        name: "strike",
        cost: [],
        damage: 100,
        targets: { benchDamage: 120, all: true },
        a5Effect: [
          { kind: "allocate_damage_counters", total: 12, perTarget: 12, fixedPerTarget: true },
        ],
      },
    ],
  });
  const bench = basic("Tera probe", { hp: 500, ruleTags: ["ex", "tera"] });
  const g = testGame(
    [user],
    [
      hit("strike"),
      check((s) => expect(s.players.B.bench[0]!.damageCounters).toBe(0)),
      { decide: ["A", { kind: "allocate_counters", allocations: [12] }] },
    ],
    { B: [dummy, bench], bench: { B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(12);
});
