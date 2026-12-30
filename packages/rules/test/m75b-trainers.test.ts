import { expect, it } from "vitest";
import {
  Energy,
  readMatch,
  restoreMatch,
  type CardDefinition,
  type MatchState,
} from "@open-poke-dojo/engine";
import { basic, identity, observers, order } from "./duel.js";
import {
  dummy,
  pay,
  source,
  pass,
  play,
  check,
  pick,
  prompt,
  testGame,
  host,
  hit,
  notPlayable,
  attach,
  cardIndex,
  G,
  drain,
  special,
} from "./m71-fixture.js";
import type { ScenarioGame } from "./table-scenarios.js";
const filler = (n: number) => Array<CardDefinition>(n).fill(G);
const mon = basic("test choice"),
  grass = basic("green", { attribute: Energy.Grass });
const view = (count: number) =>
  check((s, g) => {
    const a = readMatch(s, observers[0], g.scripts);
    if (!("viewing" in a)) throw Error("no owner view");
    expect(a.prompt?.candidates).toHaveLength(count);
    for (const o of observers.slice(1)) {
      const v = readMatch(s, o, g.scripts);
      expect(v).toMatchObject({ viewing: null, prompt: null });
      expect(JSON.stringify(v)).not.toContain("searchRef");
    }
  });
const privateState = check((s, g) => {
  const copy = structuredClone(s),
    step = copy.stack.at(-1)!.stepState;
  if (step?.kind !== "behavior") throw Error("expected persisted scope");
  step.data.extra = "spoof";
  expect(restoreMatch(copy, g.config, g.scripts).status).not.toBe("restored");
});
const choose = (c: CardDefinition, n = 1) =>
  prompt((p, g) => {
    const cards = p.candidates
      ?.filter(
        (a) =>
          g.config.content.prints[a.print]!.gameplayId === c.gameplayId &&
          p.options.includes(a.searchRef),
      )
      .slice(0, n)
      .map((x) => x.searchRef);
    if (cards?.length !== n) throw Error("absent " + c.name);
    return { kind: "select_cards", cards };
  });
const empty = drain("self");
it.each([
  "GC-001445",
  "GC-001573",
  "GC-001629",
  "GC-001533",
  "GC-001482",
  "GC-001479",
  "GC-001690",
  "GC-001489",
])("%s cannot play into an empty library", (gid) => {
  const t = source(gid);
  testGame([dummy, t, empty], [pass, pass, play(empty), notPlayable(t)]);
});
it.each(["GC-001573", "GC-001445", "GC-001629"])(
  "%s only inspects the exact printed top slice; selection is private and rest shuffles",
  (gid) => {
    const t = source(gid),
      item = source("GC-001727"),
      isD = gid === "GC-001629",
      isBill = gid === "GC-001445",
      n = isBill ? 8 : 7;
    const before = gid === "GC-001573" ? 46 : 45,
      picked = isBill ? 1 : 2;
    testGame(
      [dummy, t, ...filler(13), grass, item, grass],
      [
        ...(gid === "GC-001573" ? [] : [pass, pass]),
        play(t),
        view(n),
        ...(isBill ? [] : [pick(0), privateState]),
        ...(isD ? [choose(grass), privateState, choose(item)] : [choose(grass, picked)]),
        check((s) => expect(s.players.A.deck).toHaveLength(before - picked)),
      ],
      { tape: [order(before - picked)] },
    );
  },
);
it("Explorer takes two unfiltered privately and discards other four; no shuffle", () => {
  const t = source("GC-001533");
  testGame(
    [dummy, t],
    [
      pass,
      pass,
      play(t),
      view(6),
      pick(2),
      check((s) => {
        expect(s.players.A.discard).toHaveLength(5);
        expect(s.players.A.deck).toHaveLength(39);
      }),
    ],
  );
});
it.each(["GC-001679", "GC-001503"])("%s only recovers printed discard identities", (gid) => {
  const t = source(gid),
    cost: CardDefinition = {
      ...identity("discard any"),
      category: "trainer",
      subtype: "item",
      requires: "none",
      effect: [{ kind: "pay_discard_cost", count: 1 }],
    };
  testGame(
    [dummy, t, cost, mon],
    [
      pass,
      pass,
      notPlayable(t),
      play(cost),
      prompt((_, g) => ({ kind: "select_cards", cards: [g.hand(cardIndex(g, mon))] })),
      play(t),
      pick(),
      check((s) => expect(s.players.A.discard).toHaveLength(2)),
    ],
    { tape: gid === "GC-001679" ? [order(46)] : [] },
  );
});
it("Roark draws even if no energy in discard and retrieves one when present", () => {
  const t = source("GC-001501"),
    cost = pay(1);
  for (const recover of [true, false])
    testGame(
      [dummy, t, cost, G],
      [
        pass,
        pass,
        ...(recover ? [play(cost), pick()] : []),
        play(t),
        ...(recover ? [pick()] : []),
        check((s) => {
          expect(s.players.A.deck).toHaveLength(43);
          expect(s.players.A.discard).toHaveLength(recover ? 2 : 1);
        }),
      ],
    );
});
const handCard = (g: ScenarioGame, s: MatchState, c: CardDefinition) =>
  s.players.A.hand.some(
    (x) => g.config.content.prints[s.instances[x]!.printId]!.gameplayId === c.gameplayId,
  );
it("Dendra puts the chosen hand card on bottom then fills to five", () => {
  const t = source("GC-001418");
  testGame(
    [dummy, t, mon],
    [
      pass,
      pass,
      play(t),
      prompt((_, g) => ({ kind: "select_cards", cards: [g.hand(cardIndex(g, mon))] })),
      check((s, g) => {
        expect(handCard(g, s, mon)).toBe(false);
        expect(
          g.config.content.prints[s.instances[s.players.A.deck.at(-1)!]!.printId]!.gameplayId,
        ).toBe(mon.gameplayId);
      }),
    ],
  );
});
it("Morty pays one card then draws the opposing bench count, not the own bench count", () => {
  const t = source("GC-001537");
  testGame([dummy, t], [pass, pass, notPlayable(t)]);
  testGame(
    [dummy, t],
    [
      pass,
      pass,
      play(t),
      pick(),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(43);
        expect(s.players.A.discard).toHaveLength(2);
      }),
    ],
    { B: [dummy, mon, grass], bench: { B: [1, 2] } },
  );
});
it("MC draws two or four at the three-prize boundary", () => {
  const t = source("GC-001690"),
    victim = basic("prizes", { hp: 10, prizes: 3, ruleTags: ["GX", "tag_team"] });
  testGame(
    [dummy, t],
    [pass, pass, play(t), check((s) => expect(s.players.A.deck).toHaveLength(43))],
  );
  testGame(
    [victim, dummy, t],
    [
      pass,
      hit("hit"),
      { decide: ["B", { kind: "prize", slots: [0, 1, 2] }] },
      { decide: ["A", { kind: "promote", bench: 0 }] },
      play(t),
      check((s) => expect(s.players.A.deck).toHaveLength(41)),
    ],
    { bench: { A: [1] } },
  );
});
it("Student counts prior discarded copies, excludes the current copy and rule-box targets", () => {
  const t = source("GC-001482"),
    cost: CardDefinition = {
      ...identity("pay one"),
      category: "trainer",
      subtype: "item",
      requires: "none",
      effect: [{ kind: "pay_discard_cost", count: 1 }],
    };
  testGame(
    [dummy, t, t, cost, ...filler(11), mon, grass, basic("excluded", { ruleTags: ["ex"] })],
    [
      pass,
      pass,
      play(cost),
      prompt((_, g) => ({ kind: "select_cards", cards: [g.hand(cardIndex(g, t))] })),
      play(t),
      prompt((p) => {
        expect(p.max).toBe(2);
        expect(p.options).toHaveLength(2);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      check((s) => expect(s.players.A.deck).toHaveLength(43)),
    ],
    { tape: [order(43)] },
  );
});
it.each([true, false])("Larry: explicit coin branch, reveal and shuffle (%s)", (heads) => {
  const t = source("GC-001479"),
    evo = basic("evolution", { basic: false, stage: "stage1", evolvesFrom: mon.name });
  testGame(
    [dummy, t, ...filler(13), mon, evo],
    [
      pass,
      pass,
      play(t),
      prompt((p) => {
        expect(p.max).toBe(heads ? 2 : 1);
        expect(p.options).toHaveLength(heads ? 2 : 1);
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
      check((s) => expect(s.players.A.deck).toHaveLength(heads ? 43 : 44)),
    ],
    { tape: [heads, order(heads ? 43 : 44)] },
  );
});
it.each([0, 2])(
  "GC-001586 returns %i Pokémon and searches no more than the count actually returned",
  (n) => {
    const t = source("GC-001586");
    testGame(
      [dummy, t, mon, grass],
      [
        pass,
        pass,
        play(t),
        pick(n),
        ...(n
          ? [
              prompt((p) => {
                expect(p.max).toBe(n);
                return { kind: "select_cards", cards: p.options.map(String) };
              }),
            ]
          : []),
        check((s) => expect(s.players.A.deck).toHaveLength(45)),
      ],
      { tape: [order(45)] },
    );
    testGame([dummy, t], [pass, pass, notPlayable(t)]);
  },
);
it.each(["GC-001727", "GC-001738"])(
  "%s scans opponent bench, matches only allowed energy, and obeys coin",
  (gid) => {
    const t = source(gid),
      enh = gid === "GC-001738";
    for (const heads of enh ? [true] : [true, false])
      testGame(
        [dummy, t],
        [
          notPlayable(t),
          pass,
          attach(special, 1),
          pass,
          play(t),
          ...(heads ? [pick()] : []),
          check((s) => expect(s.players.B.bench[0]!.attachments).toHaveLength(heads ? 0 : 1)),
        ],
        { B: [dummy, special, mon], bench: { B: [2] }, tape: enh ? [] : [heads] },
      );
    if (enh)
      testGame([dummy, t], [pass, attach(G, 1), pass, notPlayable(t)], {
        B: [dummy, G, mon],
        bench: { B: [2] },
      });
  },
);
it("Lisia chooses an opposing basic, then confuses the actual incoming active", () => {
  const t = source("GC-001637");
  testGame([dummy, t], [pass, pass, notPlayable(t)]);
  testGame(
    [dummy, t],
    [
      pass,
      pass,
      play(t),
      host(),
      check((s) => expect(s.players.B.active!.conditions.exclusive?.kind).toBe("confusion")),
    ],
    { B: [dummy, mon], bench: { B: [1] } },
  );
});
it("Bianca only heals a damaged Pokémon at 30 HP or less", () => {
  const t = source("GC-001536"),
    h = basic("small", { hp: 40 });
  testGame(
    [h, t],
    [
      pass,
      pass,
      notPlayable(t),
      pass,
      hit("hit"),
      play(t),
      host(),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(0)),
    ],
  );
});
it("RFC: look_top bottom preserves the two unchosen cards in order, not a private remainder shuffle", () => {
  const probe: CardDefinition = {
    ...identity("subset shuffle probe"),
    category: "trainer",
    subtype: "item",
    requires: "deck",
    effect: [{ kind: "look_top", count: 4, pickCount: 2, remainderDestination: "bottom" }],
  };
  let before: string[] = [],
    cursor = 0;
  testGame(
    [dummy, probe],
    [
      check((s) => {
        before = s.players.A.deck.slice(2, 4);
        cursor = s.random.cursor;
      }),
      play(probe),
      pick(2),
      check((s) => {
        expect(s.players.A.deck.slice(-2)).toEqual(before);
        expect(s.random.cursor).toBe(cursor);
      }),
    ],
  );
});
it("Dendra cannot be the last hand card; with another it bottoms it then refills", () => {
  const t = source("GC-001418");
  for (const count of [4, 6]) {
    const cost = pay(count);
    testGame(
      [dummy, t, cost],
      [
        pass,
        pass,
        play(cost),
        pick(count),
        ...(count === 6
          ? [notPlayable(t)]
          : [play(t), pick(), check((s) => expect(s.players.A.hand).toHaveLength(5))]),
      ],
    );
  }
});
