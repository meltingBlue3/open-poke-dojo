import { expect, it } from "vitest";
import { Energy, type Action, type CardInstanceId } from "@open-poke-dojo/engine";
import { basic } from "./duel.js";
import {
  G,
  L,
  F,
  O,
  R,
  S,
  D,
  dummy,
  special,
  source,
  testGame,
  pass,
  hit,
  check,
  play,
  notPlayable,
  attach,
  pick,
  host,
  opt,
  pay,
  drain,
  prompt,
} from "./m71-fixture.js";
const dance: Action = { kind: "ability", slot: "F0040", target: 0 };
it("Teal Dance needs basic Grass, attaches and draws once per host", () => {
  testGame(
    [O, G],
    [
      { act: dance },
      pick(),
      check((s, g) => {
        expect(s.players.A.hand).toHaveLength(7);
        expect(s.players.A.active!.attachments).toHaveLength(1);
        expect(g.actions()).not.toContainEqual(dance);
      }),
    ],
  );
  testGame([O, special], [{ rejected: [dance, "rejected"] }]);
});
it("Dance still attaches at empty deck and Myriad Leaf Shower counts both active Pokémon", () => {
  const out = drain("self");
  testGame(
    [O, G, out],
    [
      play(out),
      { act: dance },
      pick(),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(0);
        expect(s.players.A.active!.attachments).toHaveLength(1);
      }),
    ],
  );
  testGame(
    [O, special],
    [
      attach(special),
      pass,
      attach(F),
      pass,
      hit("E0094"),
      check((s) => expect(s.players.B.active!.damageCounters).toBe(15)),
    ],
    { B: [dummy, F] },
  );
});
it.each([false, true])("Slither Wing mills the opponent including empty deck: %s", (empty) => {
  const out = drain("opponent");
  testGame(
    [S, F, out],
    [
      attach(F),
      ...(empty ? [play(out)] : []),
      hit("E0791"),
      check((s) => expect(s.players.B.discard.length).toBe(empty ? 0 : 1)),
    ],
  );
});
it("Burning Turbulence deals real attack damage, recoil and burn", () => {
  testGame(
    [S, special],
    [
      attach(special),
      hit("E0715"),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(9);
        expect(s.players.B.active!.conditions.burn).not.toBeNull();
        expect(s.players.B.active!.damageCounters).toBe(14);
      }),
    ],
    { tape: [false] },
  );
});
it("non-ex Bolt snipes with no bench weakness", () => {
  const target = basic("Weak to Dragon", {
    hp: 200,
    weakness: { attribute: Energy.Dragon, factor: 2 },
  });
  testGame(
    [D, special],
    [
      attach(special),
      hit("E1318"),
      host(1),
      check((s) => {
        expect(s.players.B.active!.damageCounters).toBe(0);
        expect(s.players.B.bench[0]!.damageCounters).toBe(9);
      }),
    ],
    { B: [dummy, target], bench: { B: [1] } },
  );
});
it("Bursting Roar discards whole hand before drawing six", () => {
  testGame(
    [R, F],
    [
      attach(F),
      hit("E0376"),
      check((s) => {
        expect(s.players.A.hand.length).toBe(6);
        expect(s.players.A.discard.length).toBe(6);
      }),
    ],
  );
});
it.each([false, true])(
  "Bellowing Thunder handles zero or cross-host selection, special energy excluded (%s)",
  (choose) => {
    testGame(
      [R, S, special, L, F],
      [
        attach(special),
        pass,
        pass,
        attach(L),
        pass,
        pass,
        attach(F, 1),
        hit("E0313"),
        opt(Number(choose)),
        ...(choose
          ? [
              prompt((p) => {
                expect(p.options).toHaveLength(2);
                return { kind: "select_cards", cards: p.options.map(String) };
              }),
            ]
          : []),
        check((s) => {
          expect(s.players.B.active!.damageCounters).toBe(choose ? 14 : 0);
          expect(s.players.A.active!.attachments).toHaveLength(choose ? 1 : 2);
          expect(s.players.A.bench[0]!.attachments).toHaveLength(choose ? 0 : 1);
        }),
      ],
      { bench: { A: [1] } },
    );
  },
);
const basket = source("GC-001436");
it("Picnic Basket rejects full boards and heals both boards without negative damage", () => {
  const fighter = basic("recoil", {
    attacks: [{ id: "tap", name: "tap", cost: [], damage: 40, recoil: { user: 20 } }],
  });
  testGame(
    [fighter, basket],
    [
      notPlayable(basket),
      hit("tap"),
      pass,
      play(basket),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(0);
        expect(s.players.B.active!.damageCounters).toBe(1);
      }),
    ],
  );
});
const catcher = source("GC-001520");
it.each([false, true])("Prime Catcher switches opponent then available own bench (%s)", (self) => {
  const reserves = basic("reserve");
  testGame(
    [O, catcher, reserves],
    [
      play(catcher),
      host(),
      ...(self ? [host()] : []),
      check((s) => {
        const def = (id: CardInstanceId) =>
          s.config.content.prints[s.instances[id]!.printId]!.gameplayId;
        expect(def(s.players.B.active!.layers[0]!.card)).toBe(reserves.gameplayId);
        expect(def(s.players.A.active!.layers[0]!.card)).toBe(
          self ? reserves.gameplayId : O.gameplayId,
        );
        expect(s.players.A.bench).toHaveLength(self ? 1 : 0);
      }),
    ],
    { B: [dummy, reserves], bench: { B: [1], A: self ? [2] : [] } },
  );
});
it("Prime Catcher cannot play without an opposing bench", () =>
  testGame([O, catcher], [notPlayable(catcher)]));
const normal = source("GC-001733"),
  superior = source("GC-001435");
it.each([1, 2])("Energy Retrieval takes one or two available basics (%s)", (n) => {
  const setup = pay(n);
  testGame(
    [O, normal, setup],
    [
      notPlayable(normal),
      play(setup),
      pick(n),
      play(normal),
      prompt((p) => {
        expect([p.min, p.max]).toEqual([1, n]);
        return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
      }),
      check((s) => expect(s.players.A.discard).toHaveLength(2)),
    ],
  );
});
it("Superior Energy Retrieval cannot recycle either newly paid basic", () => {
  const setup = pay(1);
  testGame(
    [O, superior, setup],
    [
      notPlayable(superior),
      play(setup),
      pick(),
      play(superior),
      pick(2),
      prompt((p) => {
        expect(p.options).toHaveLength(1);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      check((s) => expect(s.players.A.discard).toHaveLength(4)),
    ],
  );
});
