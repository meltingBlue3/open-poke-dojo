import { temporaryDamageFilterProbe, immunityReactivationProbe } from "./m73-rfc-probes.js";
import { expect, it } from "vitest";
import { queryEffectiveRetreat, remainingHP, type CardDefinition } from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, order, identity } from "./duel.js";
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
  host,
  play,
  prompt,
  testGame,
  notPlayable,
  special,
  pay,
  drain,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";
const filler = (n: number) => Array<CardDefinition>(n).fill(G);
const equip = (c: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "tool", target: 0, card: h(cardIndex(g, c)) }),
});
const hp = (v: number): ScenarioStep =>
  check((s, g) => expect(remainingHP(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(v));
const noDeck = drain("self");
it.each([
  "GC-001362",
  "GC-001803",
  "GC-001730",
  "GC-001427",
  "GC-001615",
  "GC-001697",
  "GC-001581",
  "GC-001496",
])("%s rejects an empty library", (gid) => {
  const t = source(gid);
  testGame([dummy, t, noDeck], [pass, pass, play(noDeck), notPlayable(t)]);
});
it.each([
  ["GC-001362", 3],
  ["GC-001400", 5],
  ["GC-001633", 4],
] as const)("%s draw count", (gid, n) => {
  const t = source(gid);
  testGame(
    [dummy, t],
    [
      pass,
      pass,
      play(t),
      check((s) => {
        expect(s.players.A.hand).toHaveLength(gid === "GC-001362" ? 10 : n);
      }),
    ],
    { tape: gid === "GC-001362" ? [] : [order(52)] },
  );
});
it("Lacey changes to eight when opponent has three prizes left", () => {
  const weak = basic("tag victim", { hp: 10, prizes: 3, ruleTags: ["GX", "tag_team"] }),
    t = source("GC-001633");
  testGame(
    [weak, dummy, t],
    [
      pass,
      hit("hit"),
      { decide: ["B", { kind: "prize", slots: [0, 1, 2] }] },
      { decide: ["A", { kind: "promote", bench: 0 }] },
      play(t),
      check((s) => expect(s.players.A.hand).toHaveLength(8)),
    ],
    { bench: { A: [1] }, tape: [order(51)] },
  );
});
it.each(["GC-001730", "GC-001427"])(
  "%s coin both branches use printed search and reveal",
  (gid) => {
    const card = source(gid);
    for (const heads of [true, false])
      testGame(
        [dummy, card, ...filler(14), basic("search me")],
        [
          play(card),
          ...(heads ? [pick()] : []),
          check((s) => {
            expect(s.players.A.deck).toHaveLength(46 - Number(heads));
            expect(s.random.requests).toBe(heads ? 5 : 4);
          }),
        ],
        { tape: heads ? [true, order(45)] : [false] },
      );
  },
);
it.each([false, true])("Pokémon Catcher switches only on heads (%s)", (heads) => {
  const card = source("GC-001729"),
    benched = basic("bench target");
  testGame(
    [dummy, card],
    [
      play(card),
      ...(heads ? [host()] : []),
      check((s, g) => {
        const id = s.players.B.active!.layers[0]!.card;
        expect(g.config.content.prints[s.instances[id]!.printId]!.gameplayId).toBe(
          heads ? benched.gameplayId : dummy.gameplayId,
        );
      }),
    ],
    { B: [dummy, benched], bench: { B: [1] }, tape: [heads] },
  );
  testGame([dummy, card], [notPlayable(card)]);
});
it.each([
  ["GC-001803", G],
  ["GC-001615", basic("Tera", { ruleTags: ["tera"] })],
  ["GC-001697", source("GC-001362")],
] as const)("%s searches its printed filter", (gid, eligible) => {
  const card = source(gid);
  testGame(
    [dummy, card, ...filler(14), eligible],
    [
      pass,
      pass,
      play(card),
      prompt((p, g) => {
        const matching = p.candidates?.find(
          (c) =>
            g.config.content.prints[c.print]!.gameplayId === eligible.gameplayId &&
            p.options.includes(c.searchRef),
        );
        if (!matching) throw Error("missing eligible identity");
        return { kind: "select_cards", cards: [matching.searchRef] };
      }),
      check((s, g) =>
        expect(
          g.config.content.prints[s.instances[s.players.A.hand.at(-1)!]!.printId]!.gameplayId,
        ).toBe(eligible.gameplayId),
      ),
    ],
    { tape: [order(44)] },
  );
});
it("Colress chooses one Stadium and one Energy in one public search, never two Energy", () => {
  const t = source("GC-001581"),
    stadium = source("GC-001592");
  testGame(
    [dummy, t, ...filler(14), stadium],
    [
      pass,
      pass,
      play(t),
      prompt((p, g) => {
        const st = p.candidates!.find(
          (x) => g.config.content.prints[x.print]!.gameplayId === stadium.gameplayId,
        )!;
        return {
          kind: "select_cards",
          cards: [st.searchRef, String(p.options.find((o) => o !== st.searchRef))],
        };
      }),
      check((s) => expect(s.players.A.deck).toHaveLength(43)),
    ],
    { tape: [order(43)] },
  );
});
it("Techno Radar pays one card then searches up to two Future Pokémon", () => {
  const t = source("GC-001496"),
    future = source("GC-000426");
  testGame(
    [dummy, t, ...filler(14), future, future],
    [
      play(t),
      pick(),
      pick(2),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(44);
        expect(s.players.A.discard).toHaveLength(2);
      }),
    ],
    { tape: [order(44)] },
  );
});
const spread = basic("spread", {
  attacks: [
    { id: "wave", name: "Wave", cost: [], damage: 50, targets: { benchDamage: 50, all: true } },
  ],
});
it("Potion refuses all healthy, heals only one chosen damaged host", () => {
  const t = source("GC-001726");
  testGame(
    [dummy, t, basic("bench")],
    [
      notPlayable(t),
      pass,
      hit("wave"),
      play(t),
      host(1),
      check((s) => {
        expect(s.players.A.active!.damageCounters).toBe(5);
        expect(s.players.A.bench[0]!.damageCounters).toBe(2);
      }),
    ],
    { bench: { A: [2] }, B: [spread] },
  );
});
it.each([
  ["GC-001805", false, 6, 2],
  ["GC-001498", false, 5, 2],
  ["GC-001498", true, 7, 0],
] as const)(
  "%s: buffs only host, attacks against active, printed trait %s",
  (gid, future, damage, retreat) => {
    const hostCard = {
        ...spread,
        retreat: 2,
        ...(future ? { ruleTags: ["future" as const] } : {}),
      },
      t = source(gid);
    testGame(
      [hostCard, t],
      [
        equip(t),
        check((s, g) =>
          expect(queryEffectiveRetreat(rulesPosition(s, g.scripts), s.players.A.active!)).toBe(
            retreat,
          ),
        ),
        hit("wave"),
        check((s) => {
          expect(s.players.B.active!.damageCounters).toBe(damage);
          expect(s.players.B.bench[0]!.damageCounters).toBe(5);
        }),
      ],
      { B: [dummy, basic("bench")], bench: { B: [1] } },
    );
  },
);
it.each([0, 2])("Eri privately selects %i opposing Items only", (n) => {
  const t = source("GC-001535"),
    item = source("GC-001726");
  testGame(
    [dummy, t],
    [
      pass,
      pass,
      play(t),
      prompt((p) => {
        expect(p.options).toHaveLength(2);
        return { kind: "select_cards", cards: p.options.slice(0, n).map(String) };
      }),
      check((s) => expect(s.players.B.discard).toHaveLength(n)),
    ],
    { B: [dummy, item, item, source("GC-001362"), special] },
  );
});
it("Team Star Grunt rejects no Energy; sends one opposing active Energy to the library top", () => {
  const t = source("GC-001422");
  testGame(
    [dummy, t],
    [
      pass,
      pass,
      notPlayable(t),
      pass,
      attach(G),
      pass,
      play(t),
      pick(),
      check((s, g) => {
        const id = s.players.B.deck[0]!;
        expect(g.config.content.prints[s.instances[id]!.printId]!.gameplayId).toBe(G.gameplayId);
        expect(s.players.B.active!.attachments).toHaveLength(0);
      }),
    ],
    { B: [dummy, G] },
  );
});
it.each([true, false])(
  "Energy Sticker needs a Basic Energy in discard and bench; heads %s",
  (heads) => {
    const t = source("GC-001475"),
      cost = pay(1);
    testGame(
      [dummy, t, cost, G, basic("bench")],
      [
        notPlayable(t),
        play(cost),
        pick(),
        play(t),
        ...(heads ? [pick(), host()] : []),
        check((s) => expect(s.players.A.bench[0]!.attachments).toHaveLength(Number(heads))),
      ],
      { bench: { A: [4] }, tape: [heads] },
    );
    testGame([dummy, t, cost, G], [play(cost), pick(), notPlayable(t)]);
  },
);
it.each([true, false])(
  "Luxurious Cape +100 and extra KO prize only without rule box (%s)",
  (box) => {
    const t = source("GC-001460"),
      h = basic("cape host", box ? { ruleTags: ["ex"], prizes: 2 } : {}),
      bench = basic("survivor");
    const rival = basic("lethal", { attacks: [{ id: "hit", name: "Hit", damage: 250, cost: [] }] });
    testGame(
      [h, t, bench],
      [
        equip(t),
        hp(box ? 100 : 200),
        pass,
        hit("hit"),
        { decide: ["B", { kind: "prize", slots: [0, 1] }] },
        { decide: ["A", { kind: "promote", bench: 0 }] },
        check((s) => expect(s.players.B.prizes.filter((p) => p.card)).toHaveLength(4)),
      ],
      { bench: { A: [2] }, B: [rival] },
    );
  },
);
it("Luxurious Cape is suppressed by Jamming Tower", () => {
  const t = source("GC-001460"),
    tower = source("GC-001592");
  testGame(
    [dummy, t, tower],
    [
      equip(t),
      hp(700),
      { handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, tower)) }) },
      hp(600),
    ],
  );
});

it("Eri rejects an empty opposing hand", () => {
  const eri = source("GC-001535");
  const empty: CardDefinition = {
    ...identity("rival discards hand"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "move_hand", side: "opponent", destination: "discard", count: "all" }],
  };
  testGame([dummy, eri, empty], [pass, pass, play(empty), notPlayable(eri)]);
});

it("RFC: temporary outgoing requireTrait filters attacker rather than the defending ex", () => {
  temporaryDamageFilterProbe([], ["ex"], 10);
  temporaryDamageFilterProbe(["ex"], [], 50);
});
it(
  "RFC: restoring Tool immunity after Tower leaves does not cure an existing condition",
  immunityReactivationProbe,
);
