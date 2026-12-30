import { expect, it } from "vitest";
import {
  Energy,
  pokemon,
  queryEffectiveAttackCost,
  queryEffectiveRetreat,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic } from "./duel.js";
import { source, check, testGame, pass, hit, cardIndex } from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
const rescue = source("GC-001525"),
  band = source("GC-001389"),
  tower = source("GC-001592"),
  charm = source("GC-001390"),
  hq = source("GC-001505");
const tool = (c: CardDefinition, target = 0): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "tool", card: hand(cardIndex(g, c)), target }),
});
const field = (c: CardDefinition): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "stadium", card: hand(cardIndex(g, c)) }),
});
const retreat = (cost: number): ScenarioStep =>
  check((s, g) => {
    expect(queryEffectiveRetreat(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(cost);
  });
const poke = (damage: number) =>
  basic("opponent", { attacks: [{ id: "chip", name: "chip", cost: [], damage }] });
it.each([
  [60, 2],
  [70, 0],
])("Rescue Board threshold after taking %i damage", (damage, cost) => {
  testGame(
    [basic("host", { retreat: 3 }), rescue, tower],
    [tool(rescue), retreat(2), pass, hit("chip"), retreat(cost!), field(tower), retreat(3)],
    { B: [poke(damage!)] },
  );
});
it("Rescue Board uses effective max HP, including the attached Bravery Charm", () => {
  testGame(
    [
      basic("two tools", {
        retreat: 3,
        staticModifiers: [{ kind: "tool_limit", limit: 2, scope: "self" }],
      }),
      rescue,
      charm,
    ],
    [tool(rescue), pass, hit("chip"), retreat(0), tool(charm), retreat(2)],
    { B: [poke(70)] },
  );
});
const prize = (side: "A" | "B"): ScenarioStep => ({ decide: [side, { kind: "prize", slot: 0 }] });
const promote = (side: "A" | "B"): ScenarioStep => ({
  decide: [side, { kind: "promote", bench: 0 }],
});
const spread = basic("striker", {
  hp: 300,
  attacks: [
    { id: "wave", name: "wave", cost: [], damage: 20, targets: { benchDamage: 20, all: true } },
  ],
});
const weak = basic("weak", { hp: 10 });
it.each([false, true])("Defiance Band when behind: active only, suppressed %s", (suppressed) => {
  testGame(
    [weak, spread, band, tower],
    [
      tool(band, 1),
      pass,
      hit("chip"),
      prize("B"),
      promote("A"),
      ...(suppressed ? [field(tower)] : []),
      hit("wave"),
      check((s) => {
        expect(s.players.B.active!.damageCounters).toBe(suppressed ? 2 : 5);
        expect(s.players.B.bench[0]!.damageCounters).toBe(2);
      }),
    ],
    { B: [poke(10), basic("bench")], bench: { A: [1], B: [1] } },
  );
});
it("Defiance Band adds no damage at tied prizes or ahead", () => {
  testGame(
    [spread, band],
    [
      tool(band),
      hit("wave"),
      prize("A"),
      promote("B"),
      pass,
      hit("wave"),
      check((s) => expect(s.players.B.active!.damageCounters).toBe(4)),
    ],
    { B: [weak, basic("replacement")], bench: { B: [1] } },
  );
});
it("Headquarters charges both basics, not the evolved host; replacement removes the surcharge", () => {
  const bud = source("GC-000088"),
    dreepy = source("GC-001327"),
    drakloak = source("GC-001329");
  const costs = (added: boolean, evolved: boolean) =>
    check((s, g) => {
      const p = rulesPosition(s, g.scripts);
      for (const side of ["A", "B"] as const) {
        const host = s.players[side].active!,
          move = pokemon(p, host).attacks[0]!;
        const delta = added && !(evolved && side === "B") ? [Energy.Colorless] : [];
        expect(queryEffectiveAttackCost(p, host, move)).toEqual([...move.cost, ...delta]);
      }
    });
  testGame(
    [bud, hq, tower],
    [
      costs(false, false),
      field(hq),
      costs(true, false),
      pass,
      pass,
      pass,
      { handAct: (hand, g) => ({ kind: "evolve", target: 0, card: hand(cardIndex(g, drakloak)) }) },
      costs(true, true),
      pass,
      field(tower),
      costs(false, true),
    ],
    { B: [dreepy, drakloak] },
  );
});
