import { executingAttack, pokemon, type CardScript } from "@open-poke-dojo/engine";

export const lockExecutedSlotNextTurn: CardScript = {
  id: "std.lock-executed-slot-next-turn",
  effectExecute({ s, seat, ops, result }) {
    const strike = s.progress.strike;
    const host = s.players[seat].active;
    const move = strike && executingAttack(s, strike.attack)?.body;
    // Borrowing a printed attack never locks a different declared attack.
    if (
      !host ||
      host.id !== strike?.user ||
      !move ||
      !pokemon(s, host).attacks.some((slot) => slot.id === move.id)
    )
      return ops.flow.complete(result(0));
    ops.modifiers.add({
      side: "self",
      modifier: {
        kind: "cannot_attack",
        scope: "entity",
        duration: "until_end_of_next_turn_of",
        value: 1,
        filter: { attackSlotId: move.id },
      },
    });
    ops.flow.complete(result(1));
  },
};
