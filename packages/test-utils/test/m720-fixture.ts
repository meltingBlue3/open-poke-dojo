import {
  advanceMatch,
  createMatch,
  handRefs,
  other,
  type Action,
  type CardScript,
  type Decision,
  type MatchConfig,
  type MatchState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { createRulesScriptSet, standardRuleset } from "@open-poke-dojo/rules";
import { definition } from "../../cards/src/package/definition.js";
import { command, permutation } from "../src/index.js";
import { energy, mon, trainer } from "./dsl-composability-fixture.js";

const entry: CardScript = {
  id: "probe.entry",
  didMoveToActive: () => ({
    kind: "effects",
    nodes: [{ kind: "optional", nodes: [{ kind: "draw_cards", count: 1 }] }],
  }),
};
export const turn: CardScript = {
  id: "probe.turn",
  validateParams: (p) => p?.when === "own" || p?.when === "rival",
  onHostTurnEnd: ({ s, seat, params }) =>
    s.turn === 3 && (s.current === seat) === (params?.when === "own"),
  effectPrompt({ prompt, frame }) {
    return prompt.choose({ values: frame.stepState ? [1, 2] : [0, 1] });
  },
  effectValidateStepState: (s, frame, data) =>
    s.current === frame.controller && data.accepted === true && Object.keys(data).length === 1,
  effectExecute({ seat, s, frame, ops, result, answer }) {
    const n = answer?.kind === "option" ? answer.option : 0;
    if (n && seat === s.current && !frame.stepState)
      return ops.flow.setStepState({ accepted: true });
    ops.flow.complete(result(ops.zones.draw(seat, n)));
  },
};
const forced: CardScript = {
  id: "probe.forced",
  onHostTurnEnd: ({ s, seat }) => s.turn === 3 && s.current === seat,
  effectExecute({ seat, ops, result }) {
    ops.flow.complete(result(ops.zones.draw(seat, 1)));
  },
};
const tool: CardScript = {
  id: "probe.tool",
  onQueryDamage: ({ step, host, defender }) =>
    step === "D5" && host === defender ? { delta: -60, consumeAttachment: true } : undefined,
};
const field: CardScript = {
  id: "probe.field",
  onCheckupStep: ({ step }) => (step === "poison" ? { poisonCountersDelta: 2 } : undefined),
};
const batch: CardScript = {
  id: "probe.batch",
  effectExecute({ s, seat, ops, result }) {
    const owner = other(seat);
    const targets = s.players[owner].bench.slice(0, 2).map(({ id }) => ({ seat: owner, id }));
    const returned = targets.filter(
      (target) => !ops.board.leavePlay(target, "deck_bottom").blocked,
    );
    if (returned.length) ops.flow.shuffle(owner);
    ops.flow.complete(result(returned.length));
  },
};
export const probes = [entry, forced, tool, field, batch];
export const scripts = createRulesScriptSet([...probes, turn]);

export function setup(hp = 100): MatchConfig {
  const ability = (id: string, when?: string) => ({
    id,
    name: id,
    script: when ? { id, params: { when } } : id,
  });
  const defs = [
    { ...mon("lead"), abilities: [ability(forced.id)] },
    {
      ...mon("entrant"),
      abilities: [{ ...ability(entry.id), quota: "entity" }, ability(turn.id, "own")],
      attacks: [
        {
          id: "hit",
          name: "hit",
          cost: [],
          damage: 130,
          a5Effect: [
            { kind: "condition", side: "opponent", spec: { kind: "poison", counters: 1 } },
            { kind: "behavior", id: batch.id },
          ],
        },
      ],
    },
    { ...mon("target"), hp, abilities: [ability(turn.id, "rival")] },
    mon("reserve"),
    { ...trainer("tool", []), subtype: "pokemon_tool", script: tool.id },
    {
      ...trainer("field", []),
      subtype: "stadium",
      script: field.id,
      staticModifiers: [
        { kind: "damage_in", scope: "both_boards", delta: -30, opponentAttackOnly: true },
      ],
    },
    energy("basic"),
  ].map((d) => definition.parse(d));
  const deck = (head: number[]) => [...head, ...Array<number>(60 - head.length).fill(7)];
  const format = "era-probe";
  return {
    matchId: "m720-synthetic",
    rules: { ...standardRuleset, format, granular: true, strictCombinationAdmission: true },
    content: {
      version: "verification",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          i + 1,
          { printId: i + 1, gameplayId: d.gameplayId, formats: [format] },
        ]),
      ),
    },
    decks: { A: deck([1, 2]), B: deck([3, 4, 4, 4, 5, 6]) },
    random: {
      version: "scripted-tape-v1",
      tape: [true, permutation(), permutation(), permutation().slice(0, 48).reverse()],
    },
  };
}

export function apply(s: MatchState, seat: SeatId, intent: Action | Decision) {
  const next = advanceMatch(s, command(s, seat, intent), scripts);
  if (next.status !== "candidate") throw Error(intent.kind + " " + next.status);
  return next.state;
}

export function atEntry(hp = 100) {
  let s = createMatch(setup(hp), scripts).state;
  s = apply(s, "A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const) {
    const hand = handRefs(s, seat);
    s = apply(s, seat, {
      kind: "placement",
      active: hand[0]!,
      bench: hand.slice(1, seat === "A" ? 2 : 4),
    });
  }
  s = apply(s, "A", { kind: "pass" });
  s = apply(s, "B", { kind: "tool", card: handRefs(s, "B")[0]!, target: 0 });
  s = apply(s, "B", { kind: "stadium", card: handRefs(s, "B")[0]! });
  s = apply(s, "B", { kind: "pass" });
  return apply(s, "A", { kind: "retreat", bench: 0, discard: [] });
}
export function atTurnEnd(entryState: MatchState, option: number) {
  const ready = apply(entryState, "A", { kind: "choose_option", option });
  return apply(ready, "A", { kind: "attack", attack: "hit" });
}
export function atPoisonKnockout() {
  let s = atTurnEnd(atEntry(70), 1);
  s = apply(s, "A", { kind: "choose_order", order: [1, 0] });
  s = apply(s, "A", { kind: "choose_option", option: 1 });
  s = apply(s, "A", { kind: "choose_option", option: 2 });
  return apply(s, "B", { kind: "choose_option", option: 1 });
}
