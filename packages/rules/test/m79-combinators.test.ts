import { expect, test } from "vitest";
import { Energy } from "@open-poke-dojo/engine";
import { makeDefenderCounterBonus } from "../src/behaviors/sv-combinators.js";
import { basic, slot } from "./duel.js";
import { check, hit, host, pass, testGame } from "./m71-fixture.js";

const normal = { id: "normal", name: "Normal", damage: 10, cost: [] };
test.each([10, 30, 40, 50])(
  "D1 counts existing defender counters at %i per counter before weakness",
  (per) => {
    const attacker = basic("counter", {
      attacks: [normal, { ...normal, id: "more", script: "std.defender-counters-" + per }],
    });
    const defender = basic("weak defender", {
      hp: 600,
      weakness: { attribute: Energy.Psychic, factor: 2 },
    });
    const g = testGame([attacker], [hit("more"), pass, hit("more"), pass, hit("normal")], {
      B: [defender],
    });
    expect(g.s.players.B.active!.damageCounters).toBe(2 + (2 * (10 + 2 * per)) / 10 + 2);
  },
);
test.each([0, -10, 10.5, 15, Number.POSITIVE_INFINITY])(
  "invalid factor %i cannot be registered",
  (per) => {
    expect(() => makeDefenderCounterBonus(per)).toThrow("invalid damage");
  },
);

const shield = basic("shield", {
  attacks: [
    {
      ...normal,
      a5Effect: [
        {
          kind: "random_branch",
          heads: [{ kind: "behavior", id: "std.protect-next-attack-turn" }],
          tails: [],
        },
      ],
    },
  ],
});
const confuser = basic("confuser", {
  attacks: [
    { ...normal, a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "confusion" } }] },
  ],
});
test.each([true, false])(
  "full protection covers attack damage and effects for just the next opposing turn, heads=%s",
  (heads) => {
    const g = testGame(
      [shield],
      [
        hit("normal"),
        hit("normal"),
        check((s) => {
          const a = s.players.A.active!;
          expect(a.damageCounters).toBe(heads ? 0 : 1);
          expect(a.conditions.exclusive?.kind === "confusion").toBe(!heads);
        }),
        pass,
        hit("normal"),
      ],
      { B: [confuser], tape: [heads] },
    );
    expect(g.s.players.A.active!.damageCounters).toBe(heads ? 1 : 2);
    expect(g.s.players.A.active!.conditions.exclusive?.kind === "confusion").toBe(true);
  },
);

const barbs = basic("barbs", { abilities: [slot("std.retaliate-three")] });
test("only the active receiving positive damage retaliates, once per hit", () => {
  const g = testGame([basic("striker")], [hit("hit"), pass, hit("hit")], {
    B: [barbs, barbs],
    bench: { B: [1] },
  });
  expect(g.s.players.A.active!.damageCounters).toBe(6);
});
test("bench damage does not trigger active-only retaliation", () => {
  const shooter = basic("shooter", {
    attacks: [{ ...normal, targets: { zone: "opponent_bench" } }],
  });
  const g = testGame([shooter], [hit("normal"), host()], { B: [barbs, barbs], bench: { B: [1] } });
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(1);
  expect(g.s.players.A.active!.damageCounters).toBe(0);
});
