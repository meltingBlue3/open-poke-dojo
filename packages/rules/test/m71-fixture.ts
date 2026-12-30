import { readFileSync } from "node:fs";
import { expect } from "vitest";
import {
  Energy,
  type CardDefinition,
  type Action,
  type Decision,
  type PlayerPrompt,
  type SeatId,
  type MatchState,
} from "@open-poke-dojo/engine";
import { basic, identity } from "./duel.js";
import {
  runCardScenario,
  type CardScenarioSpec,
  type ScenarioStep,
  type ScenarioGame,
} from "./table-scenarios.js";
export function source(id: string): CardDefinition {
  const url = new URL(`../../../content/source/cards/${id}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")).revisions[0].definition;
}
export const G = source("GC-001784"),
  L = source("GC-001787"),
  F = source("GC-001789"),
  O = source("GC-001549"),
  R = source("GC-001514"),
  S = source("GC-000424"),
  D = source("GC-000475");
export const dummy = basic("Test defender", { hp: 600 });
export const special: CardDefinition = {
  ...identity("Tri-unit test energy"),
  category: "energy",
  basic: false,
  energyProfile: {
    units: [
      [Energy.Grass, Energy.Lightning, Energy.Fighting],
      [Energy.Grass, Energy.Fighting],
      [Energy.Grass],
    ],
  },
};
export function testGame(
  A: CardDefinition[],
  steps: ScenarioStep[],
  opts: Partial<CardScenarioSpec> = {},
) {
  return runCardScenario({ name: "M7.1", A, B: [dummy], steps, ...opts });
}
export const pass: ScenarioStep = { act: { kind: "pass" } };
export const hit = (attack: string): ScenarioStep => ({ act: { kind: "attack", attack } });
export const check = (fn: (s: MatchState, g: ScenarioGame) => void): ScenarioStep => ({
  check: fn,
});
export function cardIndex(g: ScenarioGame, c: CardDefinition) {
  const side = g.s.current;
  return g.s.players[side].hand.findIndex(
    (id) => g.config.content.prints[g.s.instances[id]!.printId]!.gameplayId === c.gameplayId,
  );
}
export function play(c: CardDefinition): ScenarioStep {
  return { handAct: (hand, g) => ({ kind: "trainer", cards: [hand(cardIndex(g, c))] }) };
}
export function notPlayable(c: CardDefinition): ScenarioStep {
  return check((_, g) => {
    const idx = cardIndex(g, c);
    expect(idx).toBeGreaterThanOrEqual(0);
    const a: Action = { kind: "trainer", cards: [g.hand(idx)] };
    expect(g.actions()).not.toContainEqual(a);
    expect(g.rejected(a)).toBe("rejected");
  });
}
export function attach(c: CardDefinition, target = 0): ScenarioStep {
  return { handAct: (hand, g) => ({ kind: "attach", card: hand(cardIndex(g, c)), target }) };
}
export function prompt(
  fn: (p: PlayerPrompt, g: ScenarioGame) => Decision,
  seat: SeatId = "A",
): ScenarioStep {
  return { promptDecide: [seat, fn] };
}
export const pick = (n = 1): ScenarioStep =>
  prompt((p) => ({ kind: "select_cards", cards: p.options.slice(0, n).map(String) }));
export const host = (i = 0): ScenarioStep =>
  prompt((p) => ({ kind: "select_target", target: String(p.options[i]) }));
export const opt = (option: number): ScenarioStep => ({
  decide: ["A", { kind: "choose_option", option }],
});
export const pay = (count: number): CardDefinition => ({
  ...identity("seed-discard-" + count),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [{ kind: "pay_discard_cost", count, filter: "energy" }],
});
export const drain = (side: "self" | "opponent"): CardDefinition => ({
  ...identity("draw out " + side),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [{ kind: "draw_cards", side, count: 60 }],
});
