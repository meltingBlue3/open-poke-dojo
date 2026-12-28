import { other, type CardScript } from "@open-poke-dojo/engine";

// Move one complete in-play entity, never one layer at a time; the engine owns
// protection, attachment movement, a single shuffle and subsequent promotion.
function benchReturn(id: string, rival: boolean, destination: "hand" | "deck"): CardScript {
  return {
    id,
    effectPrompt: ({ seat, prompt }) =>
      prompt.selectEntities({
        seat: rival ? other(seat) : seat,
        zone: "bench",
        reason: "return_pokemon",
      }),
    effectExecute({ seat, answer, ops, result }) {
      if (answer?.kind !== "entity") return ops.flow.complete(result(0));
      const moved = ops.board.leavePlay(
        { seat: rival ? other(seat) : seat, id: answer.entity },
        destination,
        true,
      );
      ops.flow.complete(result(Number(!moved.blocked), moved));
    },
  };
}
const rivalActive: CardScript = {
  id: "std.return-rival-active-group",
  effectExecute({ s, seat, ops, result }) {
    const rival = other(seat),
      h = s.players[rival].active;
    if (!h) return ops.flow.complete(result(0));
    const moved = ops.board.leavePlay({ seat: rival, id: h.id }, "hand", true);
    ops.flow.complete(result(Number(!moved.blocked), moved));
  },
};
export const boardReturnScripts: readonly CardScript[] = [
  benchReturn("std.shuffle-own-bench-group", false, "deck"),
  benchReturn("std.shuffle-rival-bench-group", true, "deck"),
  benchReturn("std.return-own-bench-group", false, "hand"),
  rivalActive,
];
