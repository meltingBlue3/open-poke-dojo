import { integer, multipleOfTen, parameters } from "./parameters.js";
import {
  board,
  pokemon,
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

function healOne(id: string, amount: number, rememberTarget = false): CardScript {
  return {
    id,
    canExecuteEffect: (s, seat) => damaged(s, seat).length > 0,
    effectPrompt: ({ seat, prompt }) =>
      prompt.selectEntities({ seat, reason: "heal", filter: (h) => h.damageCounters > 0 }),
    effectExecute({ seat, answer, ops, result }) {
      if (answer?.kind !== "entity") throw Error("choose a damaged Pokémon");
      const count = ops.board.heal({ seat, id: answer.entity }, amount);
      ops.flow.complete(
        result(count, rememberTarget && count ? { selectedTargets: [answer.entity] } : {}),
      );
    },
  };
}

const discardAfterHealing: CardScript = {
  id: "std.discard-energy-after-healing",
  effectPrompt({ seat, frame, prompt }) {
    const host = frame.locals[frame.stepIndex - 1]?.selectedTargets?.[0];
    return host
      ? prompt.selectAttachments({
          seat,
          host,
          reason: "discard_energy",
          filter: (a) => a.role === "basic_energy" || a.role === "special_energy",
        })
      : null;
  },
  effectExecute({ seat, ops, answer, result }) {
    const count =
      answer?.kind === "attachments"
        ? ops.board.detach({ seat, id: answer.host }, answer.cards[0]!)
        : 0;
    ops.flow.complete(result(count));
  },
};

const clemont: CardScript = {
  id: "std.clemonts-quick-wit",
  canExecuteEffect: (s, seat) =>
    damaged(s, seat).some((h) => pokemon(s, h).attribute === Energy.Lightning),
  effectExecute({ s, ops, seat, result }) {
    let count = 0;
    for (const host of damaged(s, seat))
      if (pokemon(s, host).attribute === Energy.Lightning)
        count += ops.board.heal({ seat, id: host.id }, 60);
    ops.flow.complete(result(count));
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

const damagedOrCondition = (h: InPlayEntityRecord) =>
  h.damageCounters > 0 || !!(h.conditions.poison || h.conditions.burn || h.conditions.exclusive);

const healActive: CardScript = {
  id: "std.heal-current-active",
  validateParams: parameters({ amount: multipleOfTen(10, 990) }),
  effectExecute({ s, seat, ops, result }, p) {
    const h = s.players[seat].active;
    ops.flow.complete(result(h ? ops.board.heal({ seat, id: h.id }, Number(p?.amount)) : 0));
  },
};

const center: CardScript = {
  id: "std.heal-and-clear-conditions",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some(damagedOrCondition),
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectEntities({ seat, reason: "heal", filter: damagedOrCondition }),
  effectExecute({ seat, ops, answer, result }) {
    if (answer?.kind !== "entity") return ops.flow.complete(result(0));
    const target = { seat, id: answer.entity };
    const healed = ops.board.heal(target, 60);
    ops.board.clearConditions(target);
    ops.flow.complete(result(healed));
  },
};

const fluorite: CardScript = {
  id: "std.heal-tera-team",
  effectExecute({ s, seat, ops, result }) {
    let healed = 0;
    for (const target of board(s.players[seat]))
      if (pokemon(s, target).ruleTags?.includes("tera"))
        healed += ops.board.heal({ seat, id: target.id }, target.damageCounters * 10);
    ops.flow.complete(result(healed));
  },
};

const sandwich: CardScript = {
  id: "std.arven-sandwich",
  canExecuteEffect: (s, seat) => !!s.players[seat].active?.damageCounters,
  effectExecute({ s, seat, ops, result }) {
    const host = s.players[seat].active;
    const amount = host && pokemon(s, host).name.startsWith("派帕的") ? 100 : 30;
    ops.flow.complete(result(host ? ops.board.heal({ seat, id: host.id }, amount) : 0));
  },
};

export const boardHealingScripts: readonly CardScript[] = [
  moon,
  bianca,
  saguaro,
  healAll,
  clemont,
  discardAfterHealing,
  healOne("std.heal-one-damaged-150", 150),
  healOne("rules.potion-one-damaged", 30),
  healOne("std.heal-one-damaged-60", 60, true),
  healActive,
  center,
  fluorite,
  sandwich,
];
