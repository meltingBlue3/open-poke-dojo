import { expect } from "vitest";
import { packageRules, type LoadedPackage } from "@open-poke-dojo/cards";
import {
  advanceMatch,
  checkInvariants,
  handRefs,
  legalActions,
  readMatch,
  replayMatch,
  restoreMatch,
  type MatchState as S,
  type SeatId,
} from "@open-poke-dojo/engine";
import { materialize } from "@open-poke-dojo/rules";
import { act, answer, hand, input, open, permutation } from "./match.js";
export const deck = (opening: number[], tail: number[] = []) => [
  ...opening,
  ...Array<number>(60 - opening.length - tail.length).fill(16129),
  ...tail,
];

export function starter(pool: LoadedPackage, defaultActive: number) {
  const rules = { ...packageRules, format: pool.format };
  return function start(
    A: number[],
    {
      B = [defaultActive],
      tail = [],
      benchA = [],
      benchB = [],
      tape = [],
    }: {
      B?: number[];
      tail?: number[];
      benchA?: number[];
      benchB?: number[];
      tape?: (boolean | number[])[];
    } = {},
  ) {
    const frozen = materialize(pool.content, rules, { A: deck(A, tail), B: deck(B) });
    if (!frozen) throw Error("Illegal fixture deck");
    return open(
      {
        matchId: pool.content.version,
        content: frozen.content,
        rules: frozen.rules,
        decks: frozen.rosters,
        random: {
          version: "scripted-tape-v1",
          tape: [true, permutation(), permutation(), ...tape],
        },
      },
      { A: benchA, B: benchB },
    );
  };
}

export function resume(s: S) {
  expect(checkInvariants(s)).toEqual([]);
  const restored = restoreMatch(JSON.parse(JSON.stringify(s)), s.config);
  if (restored.status !== "restored") throw Error(restored.status);
  expect(replayMatch(s.config, s.inputs, s).status).toBe("verified");
  return restored.state;
}

export const pass = (s: S) => act(s, { kind: "pass" });
export const cycle = (s: S) => pass(pass(s));
export const attach = (s: S, id: number, target = 0) =>
  act(s, { kind: "attach", card: hand(s, s.current, id), target });
export const can = (s: S, id: number) =>
  legalActions(s, s.current).some(
    (a) => a.kind === "trainer" && a.cards.includes(hand(s, s.current, id)),
  );
export const play = (s: S, id: number) =>
  act(s, { kind: "trainer", cards: [hand(s, s.current, id)] });
export const prints = (s: S, cards: string[]) => cards.map((c) => s.instances[c]!.printId);

export function prompt(s: S, seat: SeatId = s.current) {
  const v = readMatch(s, { role: "player", seat });
  if (!("prompt" in v) || !v.prompt) throw Error("no choice for " + seat);
  return v.prompt;
}
export function select(s: S, ...ids: number[]) {
  const p = prompt(s);
  const pool =
    p.candidates ??
    handRefs(s, s.current).map((searchRef, i) => ({
      searchRef,
      print: s.instances[s.players[s.current].hand[i]!]!.printId,
    }));
  const chosen: string[] = [];
  for (const id of ids) {
    const c = pool.find((x) => x.print === id && !chosen.includes(x.searchRef));
    if (!c) throw Error("missing print " + id);
    chosen.push(c.searchRef);
  }
  return answer(s, s.current, { kind: "select_cards", cards: chosen });
}
export function reject(s: S, cards: string[]) {
  const invalid = input(s, s.current, {
    type: "decision",
    decision: { kind: "select_cards", cards },
  });
  expect(advanceMatch(s, invalid)).toMatchObject({ status: "rejected", events: [] });
}
export function target(s: S, index: number) {
  return answer(s, s.current, { kind: "select_target", target: String(prompt(s).options[index]) });
}
export const outside = [
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;
