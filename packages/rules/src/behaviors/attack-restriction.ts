import {
  board,
  remainingPrizes,
  other,
  executingAttack,
  pokemon,
  type CardScript,
} from "@open-poke-dojo/engine";

export const declarationScripts: readonly CardScript[] = [
  {
    // A failed damage-only attack still consumes the attack. D1 zero skips D2–D6,
    // including bonuses, and emits neither damage nor a prevention response.
    id: "std.fail-without-stadium",
    onQueryDamage: ({ s, step, amount }) =>
      step === "D1" && !s.stadium ? { delta: -amount } : undefined,
  },
  {
    id: "std.require-last-rival-prize",
    onQueryCanAttack: ({ s, seat }) =>
      remainingPrizes(s.players[other(seat)]) !== 1 ? false : undefined,
  },
  {
    id: "std.block-second-opening",
    onQueryCanAttack: ({ s, seat }) =>
      seat !== s.first && s.players[seat].personalTurns === 1 ? false : undefined,
  },
  {
    id: "std.require-four-rocket",
    onQueryCanAttack: ({ s, seat, host, user }) =>
      host === user &&
      board(s.players[seat]).filter((h) => pokemon(s, h).name.startsWith("火箭队的")).length < 4
        ? false
        : undefined,
  },
];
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
