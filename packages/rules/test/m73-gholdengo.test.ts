import { expect, it } from "vitest";
import { readMatch, restoreMatch, type CardDefinition } from "@open-poke-dojo/engine";
import { basic, observers, order, slot, identity } from "./duel.js";
import {
  G,
  source,
  dummy,
  attach,
  cardIndex,
  check,
  hit,
  pass,
  pick,
  play,
  prompt,
  testGame,
  notPlayable,
  special,
  pay,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const gold = source("GC-001456"),
  chest = source("GC-000435"),
  snake = source("GC-000608"),
  dudun = source("GC-000416"),
  steel = source("GC-001791"),
  flower = source("GC-000871"),
  cipher = source("GC-001530"),
  band = source("GC-001415"),
  lana = source("GC-001531"),
  gear = source("GC-001736");
const evolve = (c: CardDefinition, target = 0): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "evolve", target, card: hand(cardIndex(g, c)) }),
});
const ability = (slot: string, target = 0): ScenarioStep => ({
  act: { kind: "ability", slot, target },
});
const equip = (c: CardDefinition, target = 0): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "tool", target, card: hand(cardIndex(g, c)) }),
});
it.each([0, 1, 3])(
  "Make It Rain pays exactly %i Basic Energies; specials never selectable",
  (n) => {
    testGame(
      [chest, gold, steel, G, G, G, special],
      [
        attach(steel),
        pass,
        pass,
        evolve(gold),
        hit("E0323"),
        prompt((p, g) => {
          const sp = g.s.players.A.hand[cardIndex(g, special)]!;
          expect(p.options).not.toContain(g.hand(g.s.players.A.hand.indexOf(sp)));
          expect(p.options).toHaveLength(g.s.players.A.hand.length - 1);
          return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
        }),
        check((s) => {
          expect(s.players.B.active!.damageCounters).toBe(n * 5);
          expect(s.players.A.discard).toHaveLength(n);
        }),
      ],
    );
  },
);
it.each([0, 1])(
  "Coin Bonus at position %i has entity quota and uses its own position",
  (target) => {
    const team = target ? [dummy, chest, gold] : [chest, dummy, gold];
    testGame(
      team,
      [
        pass,
        pass,
        evolve(gold, target),
        ability("F0093", target),
        check((s, g) => {
          expect(s.players.A.deck).toHaveLength(45 - (target ? 1 : 2));
          expect(g.actions()).not.toContainEqual({ kind: "ability", slot: "F0093", target });
        }),
        pass,
        pass,
        ability("F0093", target),
      ],
      { bench: { A: [1] } },
    );
  },
);
it.each([
  [chest, "E0974", 2],
  [snake, "E0003", 1],
] as const)("Printed search attack %s / %s admits only its printed filter", (mon, id, n) => {
  testGame(
    [mon, G, ...Array<CardDefinition>(14).fill(G), dummy],
    [
      attach(G),
      hit(id),
      pick(n),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(46 - n);
        expect(s.random.requests).toBe(4);
      }),
    ],
    { tape: [order(46 - n)] },
  );
});
it("Run Away Draw shuffles evolution, Basic and attached Energy, not the other host", () => {
  testGame(
    [dummy, snake, dudun, G],
    [
      attach(G, 1),
      pass,
      pass,
      evolve(dudun, 1),
      ability("F0112", 1),
      check((s) => {
        expect(s.players.A.bench).toHaveLength(0);
        expect(s.players.A.deck).toHaveLength(45);
        expect(s.players.A.discard).toHaveLength(0);
      }),
    ],
    { bench: { A: [1] }, tape: [order(45)] },
  );
});
const wave = basic("wave", {
  attacks: [
    { id: "wave", name: "Wave", cost: [], damage: 40, targets: { benchDamage: 40, all: true } },
  ],
});
it("Flower Curtain prevents attack damage only to rule-free bench, never the active or ex", () => {
  testGame(
    [wave],
    [
      hit("wave"),
      check((s) => {
        expect(s.players.B.active!.damageCounters).toBe(4);
        expect(s.players.B.bench.map((h) => h.damageCounters)).toEqual([0, 0, 4]);
      }),
    ],
    {
      B: [dummy, flower, basic("plain"), basic("rule box", { ruleTags: ["ex"] })],
      bench: { B: [1, 2, 3] },
    },
  );
});
it("Flower Curtain does not prevent Phantom Dive damage counters", () => {
  const original = source("GC-001560");
  if (original.category !== "pokemon") throw Error("expected Dragon");
  const attack = original.attacks.find((a) => a.name === "幻影潜袭")!;
  testGame(
    [basic("copy", { attacks: [{ ...attack, cost: [] }] })],
    [
      hit(attack.id),
      { decide: ["A", { kind: "allocate_counters", allocations: [6] }] },
      check((s) => expect(s.players.B.bench[0]!.damageCounters).toBe(6)),
    ],
    { B: [dummy, flower], bench: { B: [1] } },
  );
});
it.each([false, true])("Rigid Band protects a Stage 1; tool suppression = %s", (suppressed) => {
  const tower = source("GC-001592");
  testGame(
    [chest, gold, band, tower],
    [
      equip(band),
      pass,
      pass,
      evolve(gold),
      ...(suppressed
        ? [
            {
              handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, tower)) }),
            } satisfies ScenarioStep,
          ]
        : []),
      pass,
      hit("wave"),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(suppressed ? 4 : 1)),
    ],
    { B: [wave] },
  );
});
it("Rigid Band does not protect a Basic", () =>
  testGame(
    [dummy, band],
    [
      equip(band),
      pass,
      hit("wave"),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(4)),
    ],
    { B: [wave] },
  ));
it.each([0, 1])("Pokégear looks at seven and keeps %i supporters", (n) => {
  const supporter = source("GC-001362");
  testGame(
    [dummy, gear, ...Array<CardDefinition>(12).fill(G), supporter],
    [play(gear), pick(n), check((s) => expect(s.players.A.deck).toHaveLength(46 - n))],
    { tape: [order(46 - n)] },
  );
});
it("Lana rejects empty discard; recovers three eligible cards publicly", () => {
  const cost = pay(3);
  testGame(
    [dummy, lana, cost, G, G, G],
    [
      pass,
      pass,
      notPlayable(lana),
      play(cost),
      pick(3),
      play(lana),
      pick(3),
      check((s) => expect(s.players.A.discard).toHaveLength(2)),
    ],
  );
});
it("Cipher chooses ordered private top two; a forged intermediate selection cannot restore", () => {
  const expected: string[] = [];
  const visible = check((s, g) => {
    for (const obs of observers.slice(1)) {
      const view = readMatch(s, obs, g.scripts);
      expect(view).toMatchObject({ viewing: null, prompt: null });
      expect(JSON.stringify(view)).not.toContain("searchRef");
    }
  });
  const choose = (index: number): ScenarioStep =>
    prompt((p, g) => {
      const ids = g.s.players.A.deck.filter((id) => !expected.includes(id));
      expected.push(ids[index]!);
      return { kind: "select_cards", cards: [String(p.options[index])] };
    });
  testGame(
    [dummy, cipher],
    [
      pass,
      pass,
      play(cipher),
      visible,
      choose(4),
      visible,
      check((s, g) => {
        const clone = structuredClone(s);
        const step = clone.stack.at(-1)?.stepState;
        if (step?.kind !== "behavior") throw Error("missing source step");
        step.data.first = s.players.A.hand[0];
        expect(restoreMatch(clone, g.config, g.scripts).status).not.toBe("restored");
      }),
      choose(1),
      check((s, g) => {
        for (const observer of observers.slice(1)) {
          const view = readMatch(s, observer, g.scripts);
          if (!("events" in view)) throw Error("projected events missing");
          expect(
            view.events.some((e) => e.type === "cardsRevealed" || e.type === "cardsInspected"),
          ).toBe(false);
          expect(view.prompt).toBeNull();
        }
        expect(s.players.A.deck.slice(0, 2)).toEqual(expected);
        expect(s.players.A.deck).toHaveLength(45);
      }),
    ],
    { tape: [order(43)] },
  );
});

it.each([0, 1])(
  "Cipher requires a nonempty deck and never asks for a second card at size %i",
  (size) => {
    const near: CardDefinition = {
      ...identity("almost empty " + size),
      category: "trainer",
      subtype: "item",
      requires: "deck",
      effect: [{ kind: "draw_cards", count: 45 - size }],
    };
    testGame(
      [dummy, cipher, near],
      [
        pass,
        pass,
        play(near),
        ...(size ? [play(cipher), pick(1)] : [notPlayable(cipher)]),
        check((s) => expect(s.players.A.deck.length).toBe(size)),
      ],
      { tape: size ? [order(0)] : [] },
    );
  },
);
it("Suppressing Shaymin’s ability exposes an otherwise protected bench", () => {
  const suppressor = { ...wave, abilities: [slot("opposing_basics")] };
  testGame(
    [suppressor],
    [hit("wave"), check((s) => expect(s.players.B.bench[0]!.damageCounters).toBe(4))],
    { B: [dummy, flower], bench: { B: [1] } },
  );
});
