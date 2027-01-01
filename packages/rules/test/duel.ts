import { expect } from "vitest";
import {
  advanceMatch,
  canonical,
  checkInvariants,
  createMatch,
  Energy,
  handRefs,
  legalActions,
  readMatch,
  replayMatch,
  restoreMatch,
  type AbilitySlotDefinition,
  type Action,
  type AdvanceInput,
  type CardDefinition,
  type CardDefinitionId,
  type CardScript,
  type Decision,
  type GameplayCardId,
  type MatchConfig,
  type MatchState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { createRulesScriptSet } from "../src/index.js";

type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
export const identity = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: ("script:" + name) as CardDefinitionId,
});
export function basic(name: string, overrides: Partial<Pokemon> = {}): Pokemon {
  return {
    ...identity(name),
    category: "pokemon",
    basic: true,
    hp: 100,
    retreat: 1,
    attribute: Energy.Psychic,
    weakness: null,
    resistance: null,
    attacks: [{ id: "hit", name: "Hit", damage: 10, cost: [] }],
    abilities: [],
    ...overrides,
  };
}
export function slot(
  script: string,
  quota?: AbilitySlotDefinition["quota"],
): AbilitySlotDefinition {
  return {
    id: script as AbilitySlotDefinition["id"],
    name: script,
    script,
    ...(quota ? { quota } : {}),
  };
}
const filler = {
  ...identity("Basic energy"),
  category: "energy",
  basic: true,
  provides: [Energy.Psychic],
} satisfies CardDefinition;

interface DuelOptions {
  A: CardDefinition[];
  B: CardDefinition[];
  bench?: Partial<Record<SeatId, number[]>>;
  scripts?: CardScript[];
  granular?: boolean;
  skipDecidedPromotion?: boolean;
  tape?: (number[] | boolean)[];
}
export const order = (n: number) => Array.from({ length: n }, (_, i) => i);
export const observers = [
  { role: "player", seat: "A" },
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;

export function scenario({ A, B, granular, tape, skipDecidedPromotion }: DuelOptions): MatchConfig {
  const defs = [...new Set([filler, ...A, ...B])];
  const deck = (head: CardDefinition[]) => [
    ...head.map((d) => "cn:" + (defs.indexOf(d) + 1)),
    ...Array<string>(60 - head.length).fill("cn:1"),
  ];
  return {
    matchId: "script-test",
    rules: {
      version: "script-test",
      deckSize: 60,
      benchSize: 5,
      prizeCount: 6,
      copyLimit: 4,
      firstTurn: { attack: true, supporter: false },
      ...(skipDecidedPromotion ? { skipDecidedPromotion } : {}),
      ...(granular ? { granular } : {}),
    },
    content: {
      version: "script-test",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId },
        ]),
      ),
    },
    decks: { A: deck(A), B: deck(B) },
    random: { version: "scripted-tape-v1", tape: [true, order(60), order(60), ...(tape ?? [])] },
  };
}

/** Run the public transition API, keeping even intermediate prompts eligible for cold audit. */
export function duel(options: DuelOptions) {
  const config = scenario(options);
  const scripts = createRulesScriptSet(options.scripts);
  let state = createMatch(config, scripts).state;
  function apply(input: AdvanceInput) {
    const result = advanceMatch(state, input, scripts);
    if (result.status !== "candidate")
      throw Error("Rejected " + JSON.stringify(input) + " " + result.status);
    state = result.state;
    expect(checkInvariants(state, scripts)).toEqual([]);
  }
  function decide(seat: SeatId, decision: Decision) {
    apply({
      actorSeat: seat,
      commandId: "d" + state.commitVersion,
      expectedPromptGeneration: state.observerPromptSeq[seat],
      payload: { type: "decision", decision },
    });
  }
  function settle() {
    for (let i = 0; state.next.type === "auto_continue"; i++) {
      if (i > 128) throw Error("automatic resolution did not converge");
      apply({
        actorSeat: "system",
        commandId: "c" + state.commitVersion,
        expectedCommitVersion: state.commitVersion,
        payload: { type: "auto_continue" },
      });
    }
  }
  function input(action: Action): AdvanceInput {
    return {
      actorSeat: state.current,
      commandId: "a" + state.commitVersion,
      expectedCommitVersion: state.commitVersion,
      payload: { type: "action", action },
    };
  }
  function actions() {
    return legalActions(state, state.current, scripts);
  }
  function act(action: Action) {
    expect(actions()).toContainEqual(action);
    apply(input(action));
  }
  function audit() {
    const json = JSON.parse(JSON.stringify(state)) as MatchState;
    const restored = restoreMatch(json, config, scripts);
    const replay = replayMatch(config, json.inputs, json, scripts);
    expect(restored.status).toBe("restored");
    expect(replay.status).toBe("verified");
    if (restored.status !== "restored" || replay.status !== "verified")
      throw Error("failed cold audit");
    for (const candidate of [restored.state, replay.state]) {
      expect(canonical(candidate)).toBe(canonical(state));
      for (const observer of observers)
        expect(readMatch(candidate, observer, scripts)).toEqual(
          readMatch(state, observer, scripts),
        );
    }
  }
  decide("A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const) {
    const hand = handRefs(state, seat);
    decide(seat, {
      kind: "placement",
      active: hand[0]!,
      bench: (options.bench?.[seat] ?? []).map((i) => hand[i]!),
    });
  }
  settle();
  return {
    get s() {
      return state;
    },
    config,
    scripts,
    act,
    actions,
    decide,
    settle,
    audit,
    rejected: (action: Action) => advanceMatch(state, input(action), scripts).status,
    hand: (i: number) => handRefs(state, state.current)[i]!,
    prompt: (seat: SeatId) => {
      if (state.next.type !== "decision") throw Error("expected prompt, got " + state.next.type);
      return state.next.group.prompts.find((p) => p.seat === seat)!;
    },
  };
}
