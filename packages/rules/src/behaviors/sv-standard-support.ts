import { Energy, board, definition, other, pokemon, type CardScript } from "@open-poke-dojo/engine";

export const standardSupportScripts: readonly CardScript[] = [
  {
    id: "std.inspect-opposing-hand",
    effectPrompt: ({ seat, prompt }) =>
      prompt.selectCards({
        seat: other(seat),
        zone: "hand",
        reason: "inspect_hand",
        min: 0,
        max: 0,
        filter: () => false,
        revealAllToActor: true,
        confirmEmpty: true,
      }),
    effectExecute({ s, seat, ops, result }) {
      const rival = other(seat),
        count = s.players[rival].hand.length;
      if (count) ops.zones.inspect(rival, "hand");
      ops.flow.complete(result(count));
    },
  },
  {
    id: "std.primordial-root",
    onQueryAttackCost({ s, seat, user, cost, host }) {
      if (
        host === s.players[seat].active &&
        board(s.players[other(seat)]).includes(user) &&
        pokemon(s, user).basic
      )
        return [...cost, Energy.Colorless];
    },
  },
  {
    id: "std.cover-protection",
    onQueryAttackEffectProtection: ({ host, target }) => host === target,
  },
  {
    id: "std.rocket-energy-bonus",
    onQueryDamage({ zone, step, s, user }) {
      if (
        zone === "attack" &&
        step === "D1" &&
        user.attachments.some(
          (a) => a.role === "special_energy" && definition(s, a.card).name === "火箭队能量",
        )
      )
        return { delta: 60 };
    },
  },
];
