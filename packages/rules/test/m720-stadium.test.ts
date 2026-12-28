import { board, other, type CardDefinition, type CardScript } from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity } from "./duel.js";

const field: CardScript = {
  id: "test.both-boards",
  onQueryDamage: ({ step, s, defender }) => {
    if (!board(s.players[other(s.current)]).includes(defender)) return;
    if (step === "D5") return { delta: -30 };
  },
};

const prevent: CardScript = {
  id: "test.both-prevent",
  onQueryDamage: ({ step, s, defender }) =>
    step === "D6" && board(s.players[other(s.current)]).includes(defender)
      ? { prevent: true }
      : undefined,
};

for (const mode of ["static", "D5", "D6"] as const)
  for (const owner of ["A", "B"] as const)
    test.each([false, true])(
      `${mode} field owned by ${owner} affects both sides, excludes recoil, pierce=%s`,
      (pierces) => {
        const stadium: CardDefinition = {
          ...identity("shared field"),
          category: "trainer",
          subtype: "stadium",
          requires: "none",
          effect: [],
          ...(mode === "static"
            ? {
                staticModifiers: [
                  { kind: "damage_in", delta: -30, scope: "both_boards", opponentAttackOnly: true },
                ],
              }
            : { script: mode === "D5" ? field.id : prevent.id }),
        };
        const user = basic("attacker", {
          hp: 200,
          attacks: [
            {
              id: "hit",
              name: "Hit",
              cost: [],
              damage: 50,
              recoil: { user: 40 },
              ...(pierces && { ignore: { defenderEffects: true } }),
            },
          ],
        });
        const g = duel({ A: [user, stadium], B: [user, stadium], scripts: [field, prevent] });
        if (owner === "B") g.act({ kind: "pass" });
        g.act({ kind: "stadium", card: g.hand(0) });
        if (owner === "B") g.act({ kind: "pass" });
        g.act({ kind: "attack", attack: "hit" });
        const incoming = pierces ? 5 : mode === "D6" ? 0 : 2;
        expect(g.s.players.B.active!.damageCounters).toBe(incoming);
        expect(g.s.players.A.active!.damageCounters).toBe(4);
        g.audit();
        g.act({ kind: "attack", attack: "hit" });
        expect(g.s.players.A.active!.damageCounters).toBe(incoming + 4);
        expect(g.s.players.B.active!.damageCounters).toBe(incoming + 4);
        g.audit();
      },
    );
