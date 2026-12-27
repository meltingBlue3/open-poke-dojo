import type { CardScript } from "@open-poke-dojo/engine";

const openingRedraw: CardScript = {
  id: "std.opening-discard-redraw",
  canExecuteEffect(s, seat) {
    const p = s.players[seat];
    return p.personalTurns === 1 && (p.hand.length > 0 || p.deck.length > 0);
  },
  effectExecute({ s, seat, ops, result }) {
    const discarded = ops.zones.move({
      seat,
      from: "hand",
      to: "discard",
      cards: [...s.players[seat].hand],
      reveal: "public",
    });
    const drawn = ops.zones.draw(seat, 6);
    ops.flow.complete(result(discarded + drawn));
  },
};

export const handResetScripts: readonly CardScript[] = [openingRedraw];
