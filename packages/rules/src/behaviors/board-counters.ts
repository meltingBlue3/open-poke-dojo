import { other, type CardScript } from "@open-poke-dojo/engine";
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
export const boardCounterScripts: readonly CardScript[] = [activeCounters];
