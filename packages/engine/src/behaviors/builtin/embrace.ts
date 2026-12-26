import { board, definition, pokemon } from "../../state/board.js";
import type { CardBehavior } from "../types.js";
export const embraceBehavior = Object.freeze<CardBehavior>({
  id: "embrace",
  priority: -10,
  legalMainActions(s, seat, ctx) {
    const p = s.players[seat];
    return p.discard.flatMap((id, index) => {
      const d = definition(s, id);
      if (d.category !== "energy" || !d.basic || !d.provides?.includes(5)) return [];
      return board(p).flatMap((e, target) =>
        pokemon(s, e).attribute === 5 && ctx.remainingHP(e) > 20
          ? [{ kind: "embrace" as const, index, target }]
          : [],
      );
    });
  },
  executeMainAction({ m, s, seat, afterEffect }, a) {
    if (a.kind !== "embrace") return false;
    const e = board(s.players[seat])[a.target]!;
    m.attachmentEffect({ kind: "attach_discard", target: a.target, index: a.index });
    if (s.config.rules.granular) m.pause({ kind: "embrace", target: e.id, count: 2 });
    else {
      m.countersOn(seat, e.id, 2);
      afterEffect();
    }
    return true;
  },
});
