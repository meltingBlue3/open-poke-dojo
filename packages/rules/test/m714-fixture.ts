import { type CardDefinition, Energy } from "@open-poke-dojo/engine";
import { identity } from "./duel.js";
import { cardIndex, prompt } from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

// A neutral fixture for testing A1 gates even on personal turn one.
const rainbow = [
  Energy.Psychic,
  Energy.Grass,
  Energy.Fire,
  Energy.Water,
  Energy.Lightning,
  Energy.Darkness,
];
export const battery: CardDefinition = {
  ...identity("three rainbow units"),
  category: "energy",
  basic: false,
  energyProfile: { units: [rainbow, rainbow, rainbow] },
};
export const bench = (c: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "play", card: h(cardIndex(g, c)) }),
});
export const rivalTarget = prompt(
  (p) => ({ kind: "select_target", target: String(p.options[0]) }),
  "B",
);
export const retreat: ScenarioStep = { act: { kind: "retreat", bench: 0, discard: [] } };
export const second: ScenarioStep = { decide: ["A", { kind: "resolve", index: 1 }] };
