import { expect, it } from "vitest";
import { type CardDefinition } from "@open-poke-dojo/engine";
import { basic, order } from "./duel.js";
import {
  G,
  O,
  R,
  dummy,
  source,
  testGame,
  cardIndex,
  attach,
  special,
  check,
  pass,
  pick,
  play,
  notPlayable,
  hit,
  opt,
  pay,
} from "./m71-fixture.js";
const young = source("GC-000552"),
  owl = source("GC-000554"),
  retrieval = source("GC-001435");
it.each([false, true])(
  "new Noctowl has the printed hand-evolution trigger only with Tera: %s",
  (tera) => {
    const bench = tera ? O : dummy;
    // Exactly one searchable trainer remains in the deck; 0 remains legal after inspection.
    const support = source("GC-001436");
    const A = [young, owl, bench, ...Array<CardDefinition>(13).fill(G), support];
    testGame(
      A,
      [
        pass,
        pass,
        { handAct: (hand, g) => ({ kind: "evolve", target: 0, card: hand(cardIndex(g, owl)) }) },
        ...(tera ? [opt(1), pick(1)] : []),
        check((s) => {
          expect(s.players.A.active!.layers).toHaveLength(2);
          expect(
            s.players.A.hand.some(
              (id) =>
                s.config.content.prints[s.instances[id]!.printId]?.gameplayId ===
                support.gameplayId,
            ),
          ).toBe(tera);
        }),
      ],
      { bench: { A: [2] }, tape: [order(44)] },
    );
  },
);
it("Hoothoot triples a 10-damage coin value without reusing the historical attack", () => {
  testGame(
    [young, special],
    [
      attach(special),
      hit("E0835"),
      check((s) => expect(s.players.B.active!.damageCounters).toBe(2)),
    ],
    { tape: [true, false, true] },
  );
});
it("zero eligible attachments never presents a target or discards special energy", () => {
  testGame(
    [R, special],
    [
      attach(special),
      hit("E0313"),
      check((s) => {
        expect(s.players.B.active!.damageCounters).toBe(0);
        expect(s.players.A.active!.attachments).toHaveLength(1);
      }),
    ],
  );
});
it("Superior Energy Retrieval requires both payable hand cards even if discard is stocked", () => {
  const setup = pay(4),
    second = pay(1);
  testGame([O, retrieval, setup, second], [play(setup), pick(4), notPlayable(retrieval)]);
});
it("Superior Energy Retrieval recovers four original basics, not the newly paid cards", () => {
  const setup = pay(4);
  testGame(
    [O, retrieval, setup],
    [
      play(setup),
      pick(4),
      pass,
      pass,
      play(retrieval),
      pick(2),
      pick(4),
      check((s) => expect(s.players.A.discard).toHaveLength(4)),
    ],
  );
});
it("Picnic Basket heals damage on both benches as well as the active Pokémon", () => {
  const basket = source("GC-001436");
  const spread = basic("spread", {
    attacks: [
      {
        id: "wave",
        name: "Wave",
        cost: [],
        damage: 40,
        recoil: { user: 10, bench: 10 },
        targets: { benchDamage: 40, all: true },
      },
    ],
  });
  testGame(
    [spread, basket, O],
    [
      hit("wave"),
      pass,
      play(basket),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(0);
        expect(s.players.A.bench[0]!.damageCounters).toBe(0);
        expect(s.players.B.active!.damageCounters).toBe(1);
        expect(s.players.B.bench[0]!.damageCounters).toBe(1);
      }),
    ],
    { B: [dummy, basic("other")], bench: { A: [2], B: [1] } },
  );
});
