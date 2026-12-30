import { Energy, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, identity } from "./duel.js";
import { attach, dummy, source } from "./m71-fixture.js";
import { opening, evolve } from "./m710-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
export const extras = Array.from({ length: 14 }, (_, i) => basic("extra" + i));
export const power: CardDefinition = {
  ...identity("rainbow"),
  category: "energy",
  basic: false,
  energyProfile: { units: Array(5).fill(Object.values(Energy)) },
};
export const rival = basic("second", { hp: 400 });
export const pair = { B: [dummy, rival], bench: { B: [1] } };
export const ability = (slot: string): ScenarioStep => ({
  act: { kind: "ability", slot, target: 0 },
});
export const strike = (damage: number) =>
  basic("striker", {
    attribute: Energy.Fire,
    hp: 500,
    attacks: [{ id: "strike", name: "strike", damage, cost: [] }],
  });
export const noAttack = (attack: string): ScenarioStep => ({
  rejected: [{ kind: "attack", attack }, "rejected"],
});
export const olive = source("Y1572.19973"),
  middle = source("P0929.19972"),
  seed = source("P0928.19971");
export const grow = [attach(power), ...opening, evolve(middle), ...opening, evolve(olive)];
