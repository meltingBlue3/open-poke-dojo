import { board, other, type CardScript, type AttachmentRecord } from "@open-poke-dojo/engine";

function removable(a: AttachmentRecord) {
  return a.role === "pokemon_tool" || a.role === "special_energy";
}

export const clearRivalToolsSpecialStadium: CardScript = {
  id: "std.clear-rival-tools-special-stadium",
  canExecuteEffect(s, seat) {
    return !!s.stadium || board(s.players[other(seat)]).some((h) => h.attachments.some(removable));
  },
  effectExecute({ s, seat, ops, result }) {
    const rival = other(seat);
    let count = 0;
    for (const host of board(s.players[rival])) {
      for (const a of host.attachments.filter(removable)) {
        count += ops.board.detach({ seat: rival, id: host.id }, a.card);
      }
    }
    count += Number(ops.board.discardStadium());
    ops.flow.complete(result(count));
  },
};
