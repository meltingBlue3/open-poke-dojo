import { board, definition, ref } from "../../state/board.js";
import type { Action } from "../../state/model.js";
import { canAttachEnergy } from "../../modifiers/active.js";
import type { CardBehavior } from "../types.js";
export const harmony = Object.freeze<CardBehavior>({
  id: "harmony",
  legalMainActions(s, seat, { handPlayLocked }) {
    const p = s.players[seat],
      hosts = board(p),
      actions: Action[] = [];
    if (handPlayLocked || p.attached) return actions;
    const cards = p.hand.flatMap((id, i) =>
      definition(s, id).category === "energy" ? [{ ref: ref(s, seat, i), id }] : [],
    );
    for (const [i, card] of cards.entries())
      for (const [target, host] of hosts.entries()) {
        if (!canAttachEnergy(s, host, definition(s, card.id), "hand")) continue;
        actions.push({ kind: "attach_batch", cards: [card.ref], target });
        for (const b of cards.slice(i + 1)) {
          if (!canAttachEnergy(s, host, definition(s, b.id), "hand")) continue;
          const cost = [card, b].filter(
            (x) => definition(s, x.id).energyProfile?.text === "aurora",
          ).length;
          if (p.hand.length >= 2 + cost)
            actions.push({ kind: "attach_batch", cards: [card.ref, b.ref], target });
        }
      }
    return actions;
  },
});
