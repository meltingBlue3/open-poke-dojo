import { expect, test } from "vitest";
import type { CardDefinition } from "@open-poke-dojo/engine";
import { basic, identity } from "./duel.js";
import { check, dummy, hit, opt, pass, source, testGame } from "./m71-fixture.js";
import { equip, evolve } from "./m710-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const lines = [
  ["GC-001549"],
  ["GC-001551"],
  ["GC-000012", "GC-000016", "GC-001366"],
  ["GC-000821", "GC-000822", "GC-001473"],
];
const wave = basic("spread and bench recoil", {
  attacks: [
    {
      id: "wave",
      name: "wave",
      damage: 10,
      cost: [],
      targets: { all: true, benchDamage: 30 },
      recoil: { bench: 20 },
      a5Effect: [
        { kind: "sequence", forEach: "opponent", nodes: [{ kind: "place_counter", count: 1 }] },
      ],
    },
  ],
});
const machine: CardDefinition = {
  ...identity("recoil probe"),
  category: "trainer",
  subtype: "pokemon_tool",
  effect: [],
  requires: "none",
  grantedAttacks: [
    { id: "active-recoil", name: "active-recoil", damage: 10, cost: [], recoil: { user: 40 } },
  ],
};

function prepare(ids: string[], slot: number) {
  const chain = ids.map(source);
  const steps: ScenarioStep[] = [];
  for (const stage of chain.slice(1)) {
    steps.push(pass, pass, evolve(stage, slot));
    if (stage.gameplayId === "GC-001366") steps.push(opt(0));
  }
  return { chain, steps };
}
test.each(lines.map((ids) => ({ id: ids.at(-1)!, ids })))(
  "$id: actual Tera definition blocks both seats' bench attack damage, but not attack-effect counters",
  ({ ids }) => {
    const { chain, steps } = prepare(ids, 1);
    const g = testGame(
      [wave, chain[0]!, dummy, ...chain.slice(1)],
      [
        ...steps,
        hit("wave"),
        check((s) => expect(s.players.A.bench.map((e) => e.damageCounters)).toEqual([0, 2])),
        hit("wave"),
      ],
      { B: [wave], bench: { A: [1, 2] } },
    );
    expect(g.s.players.A.bench.map((e) => e.damageCounters)).toEqual([1, 6]);
  },
);
test.each(lines.map((ids) => ({ id: ids.at(-1)!, ids })))(
  "$id: the same Tera takes its own attack recoil when Active",
  ({ ids }) => {
    const { chain, steps } = prepare(ids, 0);
    const g = testGame([...chain, machine], [...steps, equip(machine), hit("active-recoil")]);
    expect(g.s.players.A.active!.damageCounters).toBe(4);
  },
);
