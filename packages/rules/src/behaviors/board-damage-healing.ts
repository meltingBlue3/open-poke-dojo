import { other, type CardScript } from "@open-poke-dojo/engine";

/** Heal only from this strike's actual D6 damage to the opposing Active. */
export const damageHealingScripts: readonly CardScript[] = [
  {
    id: "std.heal-actual-active-damage",
    effectExecute({ s, seat, ops, result }) {
      const user = s.players[seat].active;
      const foe = s.players[other(seat)].active;
      const hit = s.progress.hit;
      if (
        s.window !== "A5" ||
        !user ||
        user.id !== s.progress.strike?.user ||
        !foe ||
        hit?.target !== foe.id
      )
        return ops.flow.complete(result(0));
      ops.flow.complete(result(ops.board.heal({ seat, id: user.id }, hit.damage)));
    },
  },
];
