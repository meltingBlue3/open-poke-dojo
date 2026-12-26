import { board, definition, ref } from "@open-poke-dojo/engine";
import type { Action } from "@open-poke-dojo/engine";
import { canAttachEnergy, handAttachmentCost } from "@open-poke-dojo/engine";
import type { CardScript } from "@open-poke-dojo/engine";
export const harmony = Object.freeze<CardScript>({
  id: "harmony",
  legalMainActions({ s, seat, handPlayLocked }) {
    const p = s.players[seat],
      hosts = board(p),
      actions: Extract<Action, { kind: "attach_batch" }>[] = [];
    if (handPlayLocked || p.attached) return actions;
    const cards = p.hand.flatMap((id, i) =>
      definition(s, id).category === "energy" ? [{ ref: ref(s, seat, i), id }] : [],
    );
    for (const [i, card] of cards.entries())
      for (const [target, host] of hosts.entries()) {
        if (!canAttachEnergy(s, host, definition(s, card.id), "hand")) continue;
        if (p.hand.length >= 1 + handAttachmentCost(s, host, definition(s, card.id)))
          actions.push({ kind: "attach_batch", cards: [card.ref], target });
        for (const b of cards.slice(i + 1)) {
          if (!canAttachEnergy(s, host, definition(s, b.id), "hand")) continue;
          const cost = [card, b].reduce(
            (total, x) => total + handAttachmentCost(s, host, definition(s, x.id)),
            0,
          );
          if (p.hand.length >= 2 + cost)
            actions.push({ kind: "attach_batch", cards: [card.ref, b.ref], target });
        }
      }
    return actions;
  },
});
