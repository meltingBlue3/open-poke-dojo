import { expect, test } from "vitest";
import type { EffectNode } from "@open-poke-dojo/engine";
import { basic, order } from "./duel.js";
import { G, L, dummy, hit, play, testGame } from "./m71-fixture.js";
import { item, opening, paired, secret } from "./m710-fixture.js";

// See m714-festival.test.ts for the released Jasmine filter.
// Test-only counterexamples. None of these synthetic effects is a release definition.
const redraw = (side: "self" | "opponent"): EffectNode => ({
  kind: "random_branch",
  heads: [{ kind: "draw_cards", count: 6, side }],
  tails: [{ kind: "draw_cards", count: 3, side }],
});
test.each(["A", "B"] as const)(
  "16358: changing the draw side cannot change who flipped, secret=%s",
  (seat) => {
    const probe = item(
      "two independent branches",
      { kind: "move_hand", count: "all", side: "both", destination: "bottom" },
      redraw("self"),
      redraw("opponent"),
    );
    const g = paired(
      (swap) => ({
        A: [dummy, probe, G, L, ...secret(seat === "A" && swap)],
        B: [dummy, ...secret(seat === "B" && swap)],
        steps: [...opening, play(probe)],
        tape: [order(7), order(7), true, false],
      }),
      [seat],
    );
    const { A, B } = g.s.players;
    expect([A.hand.length, B.hand.length]).toEqual([6, 3]);
    const rollers = g.s.events.flatMap((e) => (e.type === "coinFlipped" ? [e.seat] : []));
    expect(rollers).toEqual(["A", "A"]);
    expect(rollers).not.toEqual(["A", "B"]);
  },
);
test("18773 negative control: an unfiltered seat reduction still reduces immediate recoil", () => {
  const temporary = item("temporary seat shield", {
    kind: "modifier",
    side: "self",
    modifier: {
      kind: "damage_in",
      scope: "seat",
      value: -30,
      duration: "until_end_of_opponent_next_turn",
    },
  });
  const recoil = basic("recoil user", {
    attacks: [{ id: "hit", name: "hit", cost: [], damage: 10, recoil: { user: 40 } }],
  });
  const g = testGame([recoil, temporary], [...opening, play(temporary), hit("hit")]);
  expect(g.s.players.A.active!.damageCounters).toBe(1);
});
