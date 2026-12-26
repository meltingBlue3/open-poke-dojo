import { Energy } from "@open-poke-dojo/engine";
import { board, definition, pokemon } from "@open-poke-dojo/engine";
import type { CardScript } from "@open-poke-dojo/engine";
export const embraceBehavior = Object.freeze<CardScript>({
  id: "embrace",
  priority: -10,
  tactic: "attach_energy",
  legalMainActions(ctx) {
    const { s, seat } = ctx;
    const p = s.players[seat];
    return p.discard.flatMap((id, index) => {
      const d = definition(s, id);
      if (d.category !== "energy" || !d.basic || !d.provides?.includes(Energy.Psychic)) return [];
      return board(p).flatMap((e, target) =>
        pokemon(s, e).attribute === Energy.Psychic && ctx.remainingHP(e) > 20
          ? [ctx.action([target, index])]
          : [],
      );
    });
  },
  executeMainAction({ ops, s, seat, afterEffect }, a) {
    const [target, index] = a.targets ?? [];
    if (target === undefined || index === undefined) return false;
    const e = board(s.players[seat])[target]!;
    if (!ops.board.attach({ seat, id: e.id }, s.players[seat].discard[index]!, "discard")) {
      afterEffect();
      return true;
    }
    if (s.config.rules.granular)
      ops.flow.pause({ kind: "effect_counters", target: e.id, count: 2 });
    else {
      ops.board.dealEffectCounters({ seat, id: e.id }, 2);
      afterEffect();
    }
    return true;
  },
});
