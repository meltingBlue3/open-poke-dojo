import { expect, test } from "vitest";
import { basic, duel } from "./duel.js";
import { dummy } from "./m71-fixture.js";

const last = basic("last", { hp: 10, prizes: 6 });
const takeAll = { kind: "prize" as const, slots: [0, 1, 2, 3, 4, 5] };

test.each([true, false])(
  "a final prize only skips a decided promotion in new openings (%s)",
  (skipDecidedPromotion) => {
    const g = duel({
      A: [dummy],
      B: [last, dummy, dummy],
      bench: { B: [1, 2] },
      skipDecidedPromotion,
    });
    g.act({ kind: "attack", attack: "hit" });
    g.decide("A", takeAll);
    if (!skipDecidedPromotion) {
      expect(g.s.result).toBeNull();
      g.decide("B", { kind: "promote", bench: 1 });
    } else {
      expect(g.s.players.B.bench).toHaveLength(2);
      expect(g.s.events.findLast((event) => event.type === "victory")).toMatchObject({
        type: "victory",
        facts: { P: true, Q: false, X: false, Y: false },
      });
    }
    expect(g.s.result).toEqual({ winner: "A", reason: "ordinary" });
    g.audit();
  },
);

test.each([
  { both: true, defenderPrizes: 6, winner: "draw" },
  { both: false, defenderPrizes: 6, winner: "B" },
  // B takes the last prize and promotes first. A must still get the second choice.
  { both: true, defenderPrizes: 1, winner: "B" },
])(
  "double KO keeps promotion order and board facts (both benches=$both, A takes $defenderPrizes)",
  ({ both, defenderPrizes, winner }) => {
    const attacker = basic("recoil", {
      hp: 10,
      prizes: 6,
      attacks: [{ id: "hit", name: "hit", damage: 10, cost: [], recoil: { user: 10 } }],
    });
    const g = duel({
      A: [attacker, dummy],
      B: [basic("defender", { hp: 10, prizes: defenderPrizes }), dummy],
      bench: { A: both ? [1] : [], B: [1] },
      skipDecidedPromotion: true,
    });
    g.act({ kind: "attack", attack: "hit" });
    for (let i = 0; i < 2; i++) {
      const next = g.s.next;
      if (next.type !== "decision") throw Error("missing prize");
      const seat = next.group.prompts[0]!.seat;
      g.decide(seat, seat === "A" && defenderPrizes === 1 ? { kind: "prize", slot: 0 } : takeAll);
    }
    g.decide("B", { kind: "promote", bench: 0 });
    if (both) g.decide("A", { kind: "promote", bench: 0 });
    expect(g.s.result).toEqual({ winner, reason: "ordinary" });
    g.audit();
  },
);
