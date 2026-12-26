import { integer, side, parameters } from "./parameters.js";
import {
  board,
  other,
  isSourceHost,
  definition,
  attacks,
  Unresolved,
  type CardScript,
  type RuleContext,
  type ScriptParams,
} from "@open-poke-dojo/engine";

function count(params: ScriptParams | undefined, field = "count") {
  const n = params?.[field];
  if (
    typeof n !== "number" ||
    !Number.isInteger(n) ||
    n < (field === "remaining" ? 0 : 1) ||
    n > 60
  )
    throw new Unresolved("invalid card quantity");
  return n;
}

function effect(
  id: string,
  execute: (ctx: RuleContext, params?: ScriptParams) => number | void,
): CardScript {
  return {
    id,
    effectExecute(ctx, params) {
      const value = execute(ctx, params);
      ctx.ops.flow.complete(ctx.result(value ?? 1));
    },
  };
}

const delayed: CardScript = {
  id: "knockout.at-end",
  effectExecute({ ops, result }) {
    const blocked = ops.modifiers.add({
      side: "opponent",
      modifier: {
        kind: "delayed_knockout",
        scope: "entity",
        duration: "until_end_of_opponent_next_turn",
        value: 1,
      },
    });
    ops.flow.complete(blocked ? result(0, blocked) : result(1));
  },
};
const seal: CardScript = {
  id: "lock.attack",
  effectPrompt({ s, seat, prompt }) {
    const host = s.players[other(seat)].active;
    if (!host) return null;
    const attackNames = attacks(s, host).map((move) => move.name);
    return prompt.choose({
      reason: "lock_attack",
      attackNames,
      values: attackNames.map((_, i) => i),
    });
  },
  effectExecute({ ops, result, answer, s, seat }) {
    if (answer?.kind !== "option") return ops.flow.complete(result(0));
    const host = s.players[other(seat)].active!;
    const move = attacks(s, host)[answer.option]!;
    const denied = ops.modifiers.add({
      side: "opponent",
      modifier: {
        kind: "cannot_attack",
        scope: "entity",
        duration: "until_end_of_opponent_next_turn",
        value: 1,
        filter: { attackSlotId: move.id },
      },
    });
    ops.flow.complete(result(denied ? 0 : 1, { blocked: !!denied, selectedTargets: [host.id] }));
  },
};
function knockout(source: boolean): CardScript {
  return {
    ...(source ? { tactic: "self_knockout" as const } : {}),
    id: source ? "knockout.source" : "knockout.defender",
    effectExecute({ ops, result, s, seat, frame }) {
      const targetSeat = source ? seat : other(seat);
      const player = s.players[targetSeat];
      const target = source
        ? board(player).find((e) => isSourceHost(e, frame.sourceCards[0]))
        : player.active;
      if (!target) throw new Unresolved("knockout target left play");
      const ok = ops.board.knockOut({ seat: targetSeat, id: target.id });
      ops.flow.complete(result(Number(ok), { blocked: !ok }));
    },
  };
}

const reduceBench: CardScript = {
  id: "bench.reduce",
  validateParams: parameters({ remaining: integer(0, 8), side }),
  effectPromptActor(_s, frame, params) {
    return params?.side === "self" ? frame.controller : other(frame.controller);
  },
  effectPrompt({ s, actor, prompt }, params) {
    return prompt.selectGroup({
      seat: actor,
      zone: "bench",
      reason: "discard_bench",
      count: s.players[actor].bench.length - count(params, "remaining"),
    });
  },
  effectExecute({ ops, result, answer, seat }, params) {
    if (answer?.kind !== "entities") return ops.flow.complete(result(0));
    const owner = params?.side === "self" ? seat : other(seat);
    const moved = answer.entities.filter(
      (id) => !ops.board.leavePlay({ seat: owner, id }, "discard").blocked,
    );
    ops.flow.complete(
      result(moved.length, {
        blocked: moved.length < answer.entities.length,
        selectedTargets: moved,
      }),
    );
  },
};
const returnPokemon: CardScript = {
  id: "hand.return-pokemon",
  validateParams: parameters({ count: integer(1, 60) }),
  canExecuteEffect(s, seat, source, params) {
    return (
      s.players[seat].hand.filter((id) => id !== source && definition(s, id).category === "pokemon")
        .length >= count(params)
    );
  },
  effectPrompt({ s, seat, prompt }, params) {
    const n = count(params);
    return prompt.selectCards({
      seat,
      zone: "hand",
      min: n,
      max: n,
      reason: "return_pokemon_cost",
      filter: (id) => definition(s, id).category === "pokemon",
    });
  },
  effectExecute({ ops, seat, result, answer }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (cards.length)
      ops.zones.move({
        seat,
        cards,
        from: "hand",
        to: "deck",
        position: "bottom",
        reveal: "public",
      });
    ops.flow.complete(result(cards.length, { selectedCards: cards }));
  },
};
const swapTop: CardScript = {
  id: "exchange.hand-top",
  canExecuteEffect(s, seat) {
    return !!s.players[seat].hand.length && !!s.players[seat].deck.length;
  },
  effectPrompt({ s, seat, prompt }) {
    return s.players[seat].deck.length
      ? prompt.selectCards({ seat, zone: "hand", max: 1, reason: "swap_hand_deck_top" })
      : null;
  },
  effectExecute({ ops, seat, result, answer }) {
    if (answer?.kind !== "cards") return ops.flow.complete(result(0));
    ops.zones.exchange(seat, { hand: answer.cards[0]! }, "deck_top");
    ops.flow.complete(result(1, { selectedCards: answer.cards }));
  },
};

export const tacticalScripts: readonly CardScript[] = [
  effect("lock.trainers", ({ ops }) => ops.modifiers.lock("trainer_hand")),
  effect("lock.hand", ({ ops }) => ops.modifiers.lock("hand")),
  {
    validateParams: parameters({ count: integer(1, 60), side }),
    ...effect("mill.deck", ({ ops, s, seat }, params) => {
      const owner = params?.side === "self" ? seat : other(seat);
      const cards = s.players[owner].deck.slice(0, count(params));
      return ops.zones.move({ seat: owner, from: "deck", to: "discard", cards });
    }),
  },
  delayed,
  seal,
  knockout(true),
  knockout(false),
  reduceBench,
  swapTop,
  returnPokemon,
];
