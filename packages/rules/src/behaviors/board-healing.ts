import { integer, parameters } from "./parameters.js";
import {
  board,
  other,
  type CardScript,
  type ScriptState,
  type SeatId,
  Energy,
  remainingHP,
  type InPlayEntityRecord,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

const criticallyDamaged = (s: ScriptState, h: InPlayEntityRecord) =>
  h.damageCounters > 0 && remainingHP(s, h) <= 30;

const moon: CardScript = {
  id: "w2.moonlit",
  canExecuteEffect: (s, seat) =>
    board(s.players[seat]).some((h) => h.damageCounters > 0) &&
    s.players[seat].hand.some((c) => basicType(s, c) === Energy.Psychic),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "hand",
      max: 1,
      reason: "discard_psychic",
      filter: (c) => basicType(s, c) === Energy.Psychic,
    }),
  effectExecute({ seat, s, ops, result, answer }) {
    if (answer?.kind !== "cards") throw Error("missing energy");
    ops.zones.move({ seat, from: "hand", to: "discard", cards: answer.cards, cost: true });
    const n = board(s.players[seat]).reduce(
      (v, h) => v + ops.board.heal({ seat, id: h.id }, 30),
      0,
    );
    ops.flow.complete(result(n));
  },
};

const bianca: CardScript = {
  id: "w2.bianca",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some((h) => criticallyDamaged(s, h)),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectEntities({ seat, reason: "heal", filter: (h) => criticallyDamaged(s, h) }),
  effectExecute({ ops, result, seat, answer }) {
    ops.flow.complete(
      result(answer?.kind === "entity" ? ops.board.heal({ seat, id: answer.entity }) : 0),
    );
  },
};

function damaged(s: ScriptState, seat: SeatId) {
  return board(s.players[seat]).filter((h) => h.damageCounters > 0);
}

const saguaro: CardScript = {
  id: "w3.saguaro",
  canExecuteEffect: (s, seat) => damaged(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const x = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const pool = damaged(s, seat);
    if (!x && pool.length > 1) return prompt.choose({ values: [1, 2], reason: "heal_count" });
    const count = x?.count === 2 ? 2 : 1;
    return prompt.selectGroup({
      seat,
      zone: "board",
      reason: "heal",
      count,
      filter: (h) => pool.includes(h),
    });
  },
  effectExecute({ seat, ops, answer, result }) {
    if (answer?.kind === "option") return ops.flow.setStepState({ count: answer.option });
    if (answer?.kind !== "entities") throw Error("missing heal targets");
    const n = answer.entities.reduce((sum, id) => sum + ops.board.heal({ seat, id }, 50), 0);
    ops.flow.complete(result(n));
  },
  effectValidateStepState: (s, f, d) =>
    Object.keys(d).length === 1 &&
    (d.count === 1 || d.count === 2) &&
    damaged(s, f.controller).length >= 2,
};

const hurt: CardScript = {
  id: "rules.potion-one-damaged",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some((h) => h.damageCounters > 0),
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectEntities({ seat, reason: "heal", filter: (h) => h.damageCounters > 0 }),
  effectExecute({ seat, answer, ops, result }) {
    if (answer?.kind !== "entity") throw Error("choose a damaged Pokémon");
    ops.flow.complete(result(ops.board.heal({ seat, id: answer.entity }, 30)));
  },
};

const healAll: CardScript = {
  id: "rules.heal-all-boards",
  validateParams: parameters({ amount: (n) => integer(10, 990)(n) && Number(n) % 10 === 0 }),
  canExecuteEffect(s, seat) {
    return [seat, other(seat)].some((id) => board(s.players[id]).some((e) => e.damageCounters > 0));
  },
  effectExecute({ s, seat, ops, result }, p) {
    let count = 0;
    for (const side of [seat, other(seat)])
      for (const host of board(s.players[side]))
        count += ops.board.heal({ seat: side, id: host.id }, Number(p?.amount));
    ops.flow.complete(result(count));
  },
};

export const boardHealingScripts: readonly CardScript[] = [moon, bianca, saguaro, hurt, healAll];
