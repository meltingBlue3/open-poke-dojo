import { readFileSync } from "node:fs";
import { expect } from "vitest";
import {
  advanceMatch,
  coin,
  lookup,
  readMatch,
  shuffle,
  splitMixSeed,
  type CardDefinition,
  type MatchState,
  type EffectNode,
  type MatchConfig,
  type Action,
  type Decision,
} from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { definition } from "../../cards/src/package/definition.js";
import { checkState } from "./dsl-composability-fixture.js";
import { command, currentPrompt, opening, trainerAction } from "../src/index.js";
import { config, actions, answer, act, attach, cycle, evolve, pass, use } from "./scenarios.js";

export const formalIds = [
  "GC-001260",
  "GC-001262",
  "GC-001264",
  "GC-001812",
  "GC-001311",
  "GC-000557",
  "GC-000559",
  "GC-000549",
  "GC-000553",
  "GC-001100",
  "GC-001102",
  "GC-001824",
  "GC-001826",
  "GC-001829",
];
export function formal(
  a: string[],
  b: string[] = ["cn:31030"],
  prep: EffectNode[] = [],
): MatchConfig {
  const c = config(a, b, [], prep);
  c.rules.granular = false;
  for (const id of formalIds) {
    const raw = JSON.parse(
      readFileSync(
        new URL("../../../content/source/cards/" + id + ".json", import.meta.url),
        "utf8",
      ),
    ) as {
      prints: { printId: string }[];
      revisions: { definition: CardDefinition }[];
    };
    const d = definition.parse(raw.revisions[0]!.definition);
    c.content.definitions[d.gameplayId] = d;
    for (const { printId } of raw.prints)
      c.content.prints[printId] = { printId, gameplayId: d.gameplayId };
  }
  return c;
}
export function seeded(c: MatchConfig) {
  let seed = 1;
  let rng: ReturnType<typeof coin>;
  let random: MatchConfig["random"];
  do {
    random = { version: "xoshiro128ss-v1", seed: splitMixSeed(seed++) };
    rng = coin(random, "opening");
  } while (rng.record.result !== true);
  c.random = random;
  for (const seat of ["A", "B"] as const) {
    rng = shuffle(random, seat, c.decks[seat].length, rng.next);
    const desired = c.decks[seat];
    const inverse: string[] = [];
    (rng.record.result as number[]).forEach((source, i) => {
      inverse[source] = desired[i]!;
    });
    c.decks[seat] = inverse;
  }
  return c;
}
export function readFormal(s: MatchState, observer: Parameters<typeof readMatch>[1]) {
  return readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
}
export const checked = (s: MatchState) => checkState(s);
export const select = (s: MatchState, ...cards: string[]) =>
  checked(answer(s, { kind: "select_cards", cards }));
export const pickTarget = (s: MatchState, index = 0) =>
  checked(answer(s, { kind: "select_target", target: String(currentPrompt(s).options[index]) }));
export const choose = (s: MatchState, option: number) =>
  checked(answer(s, { kind: "choose_option", option }));
export const printIds = (s: MatchState, cards: string[]) =>
  cards.map((id) => s.instances[id]!.printId);
export function candidate(s: MatchState, print: string) {
  return currentPrompt(s).candidates!.find(
    (c) => c.print === print && currentPrompt(s).options.includes(c.searchRef),
  )!.searchRef;
}
export function legalTrainer(s: MatchState, print: string) {
  return actions(s).some((x) => JSON.stringify(x) === JSON.stringify(trainerAction(s, print)));
}
export function rejected(s: MatchState, action: Action) {
  expect(actions(s)).not.toContainEqual(action);
  expect(advanceMatch(s, command(s, s.current, action), DEFAULT_RULE_SCRIPTS).status).toBe(
    "rejected",
  );
  checked(s);
}
export function decisionRejected(s: MatchState, d: Decision) {
  expect(advanceMatch(s, command(s, currentPrompt(s).seat, d), DEFAULT_RULE_SCRIPTS).status).toBe(
    "rejected",
  );
}
export function onlyActorInspected(s: MatchState) {
  const operator = readFormal(s, { role: "player", seat: "A" });
  expect(operator.role).toBe("player");
  if (operator.role === "verifier") throw Error("unexpected verifier");
  expect(operator.events.some((e) => e.type === "cardsInspected")).toBe(true);
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const v = readFormal(s, observer);
    if (v.role === "verifier") throw Error("unexpected verifier");
    expect(v.events.some((e) => e.type === "cardsInspected")).toBe(false);
  }
}
export function player(
  c: MatchConfig,
  firstEvolution: string,
  energies: string[],
  ownBench: number[] = [],
  foeBench: number[] = [],
) {
  let s = opening(seeded(c), ownBench, foeBench);
  for (let i = 0; i < energies.length; i++) {
    s = attach(s, energies[i]!);
    if (i === 0) s = evolve(cycle(s), firstEvolution);
    else if (i < energies.length - 1) s = cycle(s);
  }
  return checked(s);
}
export function clearDeck(s: MatchState) {
  return checked(use(s, "cn:30016"));
}
export function neutralDefender(c: MatchConfig) {
  const b = lookup(c.content, "cn:31030");
  if (b.category !== "pokemon") throw Error("bad defender");
  b.hp = 500;
  b.weakness = null;
  b.resistance = null;
  return c;
}
export function activate(s: MatchState, slot: string) {
  return checked(act(s, { kind: "ability", target: 0, slot }));
}
export function assertPrivatePrompt(s: MatchState) {
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(readFormal(s, observer)).toMatchObject({
      prompt: null,
      promptMeta: null,
      viewing: null,
    });
  }
}
export { opening, attach, cycle, evolve, pass, use, currentPrompt, trainerAction };
