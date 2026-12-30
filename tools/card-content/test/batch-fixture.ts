import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect } from "vitest";
import type { LoadedPackage } from "@open-poke-dojo/cards";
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
export const deck = (opening: string[], tail: string[] = [], filler = "cn:16129") => [
  ...opening,
  ...Array<string>(60 - opening.length - tail.length).fill(filler),
  ...tail,
];

export function starter(
  { content, rules }: LoadedPackage["profiles"][string],
  defaultActive: string,
  filler = "cn:16129",
) {
  return function start(
    A: string[],
    {
      B = [defaultActive],
      tail = [],
      benchA = [],
      benchB = [],
      tape = [],
    }: {
      B?: string[];
      tail?: string[];
      benchA?: number[];
      benchB?: number[];
      tape?: (boolean | number[])[];
    } = {},
  ) {
    const frozen = materialize(
      content,
      rules,
      {
        A: deck(A, tail, filler),
        B: deck(B, [], filler),
      },
      DEFAULT_RULE_SCRIPTS,
    );
    if (!frozen) throw Error("Illegal fixture deck");
    return open(
      {
        matchId: content.version,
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
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  const restored = restoreMatch(JSON.parse(JSON.stringify(s)), s.config, DEFAULT_RULE_SCRIPTS);
  if (restored.status !== "restored") throw Error(restored.status);
  expect(replayMatch(s.config, s.inputs, s, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
  return restored.state;
}

export const pass = (s: S) => act(s, { kind: "pass" });
export const cycle = (s: S) => pass(pass(s));
export const attach = (s: S, id: string, target = 0) =>
  act(s, { kind: "attach", card: hand(s, s.current, id), target });
export const can = (s: S, id: string) =>
  legalActions(s, s.current, DEFAULT_RULE_SCRIPTS).some(
    (a) => a.kind === "trainer" && a.cards.includes(hand(s, s.current, id)),
  );
export const play = (s: S, id: string) =>
  act(s, { kind: "trainer", cards: [hand(s, s.current, id)] });
export const prints = (s: S, cards: string[]) => cards.map((c) => s.instances[c]!.printId);

export function prompt(s: S, seat: SeatId = s.current) {
  const v = readMatch(s, { role: "player", seat }, DEFAULT_RULE_SCRIPTS);
  if (!("prompt" in v) || !v.prompt) throw Error("no choice for " + seat);
  return v.prompt;
}
export function select(s: S, ...ids: string[]) {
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
  expect(advanceMatch(s, invalid, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "rejected",
    events: [],
  });
}
export function target(s: S, index: number) {
  return answer(s, s.current, { kind: "select_target", target: String(prompt(s).options[index]) });
}
export const outside = [
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;

export const active = (s: S, seat: SeatId = "A") => s.players[seat].active!;
export const actions = (s: S) => legalActions(s, s.current, DEFAULT_RULE_SCRIPTS);
export const attack = (s: S, attack: string) => act(s, { kind: "attack", attack });
export const moves = (s: S) =>
  actions(s)
    .filter((a) => a.kind === "attack")
    .map((a) => a.attack);
export const invoke = (s: S, slot: string, target = 0) => act(s, { kind: "ability", target, slot });
export const hosts = (s: S, slot: string) =>
  actions(s).flatMap((a) => (a.kind === "ability" && a.slot === slot ? [a.target] : []));
export const evolve = (s: S, id: string, target = 0, candy?: string) =>
  act(s, {
    kind: "evolve",
    card: hand(s, s.current, id),
    target,
    ...(candy ? { candy: hand(s, s.current, candy) } : {}),
  });
export const take = (s: S, seat: SeatId) => answer(s, seat, { kind: "prize", slots: [0] });
export const promote = (s: S, seat: SeatId) => answer(s, seat, { kind: "promote", bench: 0 });
