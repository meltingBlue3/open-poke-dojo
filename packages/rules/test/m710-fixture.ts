import { expect } from "vitest";
import {
  advanceMatch,
  canonical,
  createMatch,
  readMatch,
  restoreMatch,
  type CardDefinition,
  type EffectNode,
  type MatchState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { identity, observers } from "./duel.js";
import { cardIndex, check, dummy, G, L, pass, testGame } from "./m71-fixture.js";
import type { CardScenarioSpec, ScenarioGame, ScenarioStep } from "./table-scenarios.js";

export const opening = [pass, pass];
export const use = { act: { kind: "use_stadium" } } as const;
export const noUse = check((_, g) => {
  expect(g.actions()).not.toContainEqual(use.act);
  expect(g.rejected(use.act)).toBe("rejected");
});
export const field = (c: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, c)) }),
});
export const equip = (c: CardDefinition, target = 0): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "tool", card: h(cardIndex(g, c)), target }),
});
export const evolve = (c: CardDefinition, target = 0): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "evolve", card: h(cardIndex(g, c)), target }),
});
export const prize = (seat: SeatId, slot = 0): ScenarioStep => ({
  decide: [seat, { kind: "prize", slot }],
});
export const promote = (seat: SeatId, bench = 0): ScenarioStep => ({
  decide: [seat, { kind: "promote", bench }],
});
export const item = (name: string, ...effect: EffectNode[]): CardDefinition => ({
  ...identity(name),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect,
});
export const draw = (count: number) => item("draw-" + count, { kind: "draw_cards", count });
export const pad = (head: CardDefinition[], until = 15) => [
  ...head,
  ...Array<CardDefinition>(until - head.length).fill(G),
];
export const secret = (swap: boolean) => (swap ? [L, G] : [G, L]);

type Case = Omit<CardScenarioSpec, "name" | "B"> & { B?: CardDefinition[] };

// Cold-start before every input, including the engine's granular continuations.
function coldTrace(game: ScenarioGame) {
  const { config, scripts } = game;
  let live = createMatch(config, scripts).state;
  let state = live;
  const trace = observers.map(() => [] as string[]);
  function snapshot(s: MatchState) {
    observers.forEach((o, i) => trace[i]!.push(canonical(readMatch(s, o, scripts))));
  }
  for (const input of game.s.inputs) {
    const restored = restoreMatch(JSON.parse(JSON.stringify(state)), config, scripts);
    if (restored.status !== "restored") throw Error("failed to resume " + state.next.type);
    expect(canonical(restored.state)).toBe(canonical(state));
    state = restored.state;
    snapshot(state);
    const hot = advanceMatch(live, input, scripts);
    if (hot.status !== "candidate") throw Error("live replay failed " + input.commandId);
    live = hot.state;
    const result = advanceMatch(state, input, scripts);
    if (result.status !== "candidate") throw Error("rejected continuation " + input.commandId);
    state = result.state;
    expect(canonical(state)).toBe(canonical(live));
  }
  expect(canonical(state)).toBe(canonical(game.s));
  snapshot(state);
  return trace;
}

// Only the observers named in 'sees' may distinguish the two hidden deals.
// Compare entire projections, including prompts, actions, events and public replay.
export function paired(build: (swap: boolean) => Case, sees: SeatId[] = ["A"]) {
  function run(swap: boolean) {
    const { A, steps, ...opts } = build(swap);
    const game = testGame(A, [...steps], { B: [dummy], ...opts });
    return { game, trace: coldTrace(game) };
  }
  const left = run(false),
    right = run(true);
  observers.forEach((o, i) => {
    const visible = o.role === "player" && sees.includes(o.seat);
    const a = left.trace[i]!,
      b = right.trace[i]!;
    expect(a.length).toBe(b.length);
    const diff = a.findIndex((v, j) => v !== b[j]);
    expect(diff >= 0, JSON.stringify(o) + " first different step " + diff).toBe(visible);
  });
  return left.game;
}
