import {
  Energy,
  other,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";
import { integer, parameters } from "./parameters.js";

const activeCounters: CardScript = {
  id: "std.place-opposing-active-counters",
  validateParams: parameters({ count: integer(1, 60) }),
  effectExecute({ s, seat, ops, result }, p) {
    const target = other(seat),
      host = s.players[target].active;
    ops.flow.complete(
      result(
        host ? ops.board.dealEffectCounters({ seat: target, id: host.id }, Number(p?.count)) : 0,
      ),
    );
  },
};

const bomb = (rival: boolean): CardScript => ({
  id: rival ? "std.two-counters-opponent" : "std.two-counters-own-active",
  effectPrompt: ({ seat, prompt }) =>
    rival ? prompt.selectEntities({ seat: other(seat), reason: "place_counters" }) : null,
  effectExecute({ s, seat, ops, answer, result }) {
    const owner = rival ? other(seat) : seat;
    const id = rival
      ? answer?.kind === "entity"
        ? answer.entity
        : undefined
      : s.players[seat].active?.id;
    const n = id ? ops.board.dealEffectCounters({ seat: owner, id }, 2) : 0;
    ops.flow.complete(result(n));
  },
});

const discardGrass = (s: ScriptState, seat: SeatId) =>
  s.players[seat].discard.filter((c) => basicType(s, c) === Energy.Grass);

const tea: CardScript = {
  id: "std.discard-grass-counter-shuffle",
  effectPrompt: ({ s, seat, prompt }) =>
    discardGrass(s, seat).length
      ? prompt.selectEntities({ seat: other(seat), zone: "board", reason: "damage_target" })
      : null,
  effectExecute({ s, seat, ops, answer, result }) {
    const cards = discardGrass(s, seat);
    if (!cards.length) return ops.flow.complete(result(0));
    if (answer?.kind !== "entity") throw Error("missing counter recipient");
    const n = ops.board.dealEffectCounters(
      { seat: other(seat), id: answer.entity },
      cards.length * 2,
    );
    // "then" is conditional on an actual counter placement (official E-20 and card Q&A).
    if (n)
      ops.zones.move({
        seat,
        from: "discard",
        to: "deck",
        position: "shuffle",
        cards,
        reveal: "public",
      });
    ops.flow.complete(result(n, { selectedTargets: [answer.entity], selectedCards: cards }));
  },
};

const chooseSelfCounters: CardScript = {
  id: "std.choose-self-counters",
  effectPrompt: ({ prompt }) =>
    prompt.choose({ reason: "counter_count", values: Array.from({ length: 13 }, (_, i) => i) }),
  effectExecute({ s, seat, answer, ops, result }) {
    const h = s.players[seat].active!;
    const n = answer?.kind === "option" ? answer.option : 0;
    ops.flow.complete(result(ops.board.dealEffectCounters({ seat, id: h.id }, n)));
  },
};

export const boardCounterScripts: readonly CardScript[] = [
  activeCounters,
  bomb(true),
  bomb(false),
  tea,
  chooseSelfCounters,
];
