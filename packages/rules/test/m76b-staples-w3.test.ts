import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { packageBodySchema } from "../../cards/src/index.js";
import { expect, it } from "vitest";
import {
  readMatch,
  findScriptResolutionErrors,
  pokemon,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";
import { basic, identity, observers, order } from "./duel.js";
import {
  testGame,
  dummy,
  pick,
  prompt,
  host,
  hit,
  pass,
  play,
  notPlayable,
  source,
  G,
  check,
  drain,
  cardIndex,
  attach,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

function handSelect(card: CardDefinition) {
  return prompt((_, g) => ({ kind: "select_cards", cards: [g.hand(cardIndex(g, card))] }));
}
const handSize = (n: number) => check((s) => expect(s.players.A.hand).toHaveLength(n));
const discardAny: CardDefinition = {
  ...identity("M76b fixture discard"),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [{ kind: "pay_discard_cost", count: 1 }],
};
const inspect = check((s, g) => {
  const a = readMatch(s, observers[0], g.scripts);
  if (!("viewing" in a)) throw Error("no player view");
  expect(a.prompt?.candidates?.length).toBeGreaterThan(0);
  for (const o of observers.slice(1)) {
    const v = readMatch(s, o, g.scripts);
    expect(v).toMatchObject({ viewing: null, prompt: null });
    expect(JSON.stringify(v)).not.toContain("searchRef");
  }
});
it.each(["GC-001653", "GC-001723"])(
  "%s draws the printed three, but not from an empty library",
  (gid) => {
    const t = source(gid);
    const e = drain("self");
    testGame([dummy, t], [pass, pass, play(t), handSize(10)]);
    testGame([dummy, t, e], [pass, pass, play(e), notPlayable(t)]);
  },
);
it.each(["GC-001487", "GC-001621"])(
  "%s cannot target an empty discard; requires at least one eligible public card",
  (gid) => {
    const t = source(gid);
    const target = {
      ...source("GC-001653"),
      ...identity(gid === "GC-001487" ? "妮莫" : "M76b supporter"),
    } as CardDefinition;
    testGame(
      [dummy, t, discardAny, target],
      [
        pass,
        pass,
        notPlayable(t),
        play(discardAny),
        handSelect(target),
        play(t),
        check((_, g) => {
          const p = g.prompt("A");
          expect(p.min).toBe(1);
          expect(p.options).toHaveLength(1);
        }),
        pick(),
        check((s) => expect(s.players.A.discard).toHaveLength(2)),
      ],
      { tape: [] },
    );
  },
);
it.each(["GC-001630", "GC-001518", "GC-001650"])(
  "%s can inspect and legally fail to find, without leaking the search",
  (gid) => {
    const t = source(gid);
    testGame(
      [dummy, t],
      [
        pass,
        pass,
        play(t),
        inspect,
        check((_, g) => expect(g.prompt("A").min).toBe(0)),
        pick(0),
        check((s) => expect(s.players.A.deck).toHaveLength(45)),
      ],
      { tape: [order(45)] },
    );
  },
);
it.each(["GC-001630", "GC-001518", "GC-001650"])(
  "%s filters the exact card and publicly fetches the choice",
  (gid) => {
    const t = source(gid),
      eligible =
        gid === "GC-001630"
          ? basic("M76b ex", { ruleTags: ["ex"] })
          : gid === "GC-001518"
            ? basic("M76b stage one", { basic: false, stage: "stage1", evolvesFrom: "M76b base" })
            : source("GC-001839");
    testGame(
      [dummy, t, ...Array<CardDefinition>(13).fill(G), eligible],
      [
        pass,
        pass,
        play(t),
        inspect,
        pick(),
        check((_, g) => expect(cardIndex(g, eligible)).toBeGreaterThanOrEqual(0)),
      ],
      { tape: [order(44)] },
    );
  },
);
it("Iris pays exactly one additional hand card before drawing to six", () => {
  const t = source("GC-001689");
  testGame(
    [dummy, t, discardAny, G],
    [pass, pass, play(discardAny), handSelect(G), play(t), pick(), handSize(6)],
  );
});
it("Grusha counts energy on any friendly host, not the opponent; when already full no play", () => {
  const t = source("GC-001440");
  testGame(
    [dummy, t, discardAny, G],
    [pass, pass, play(discardAny), handSelect(G), play(t), handSize(7)],
  );
  testGame([dummy, t, G], [pass, pass, attach(G), notPlayable(t)]);
});
it("Letter cannot fetch solely because a target is in the library", () => {
  const t = source("GC-001414");
  testGame([dummy, t, G], [notPlayable(t), pass, pass, notPlayable(t)]);
});
const useStadium = { act: { kind: "use_stadium" } } as const;
const playStadium = (c: CardDefinition): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "stadium", card: hand(cardIndex(g, c)) }),
});
it("Town Store offers a private search to either player, limited per player turn", () => {
  const t = source("GC-001485");
  testGame(
    [dummy, t],
    [
      playStadium(t),
      useStadium,
      inspect,
      pick(0),
      check((_, g) => expect(g.actions()).not.toContainEqual(useStadium.act)),
      pass,
      useStadium,
      prompt(() => ({ kind: "select_cards", cards: [] }), "B"),
    ],
    { tape: [order(46), order(46)] },
  );
});
it("a private hand-to-top move rotates the hand ref and leaves only internal I11 evidence", () => {
  const id = "w3-probe.night";
  const t: CardDefinition = {
    ...identity("Night probe"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [{ kind: "behavior", id }],
  };
  let epoch = 0;
  const g = testGame(
    [dummy, t, G],
    [
      playStadium(t),
      useStadium,
      check((s) => {
        epoch = s.players.A.epoch;
      }),
      handSelect(G),
    ],
    {
      scripts: [
        {
          id,
          effectPrompt: ({ seat, prompt }) =>
            prompt.selectCards({ seat, zone: "hand", max: 1, reason: "top" }),
          effectExecute: ({ seat, answer, ops, result }) =>
            ops.flow.complete(
              result(
                ops.zones.move({
                  seat,
                  from: "hand",
                  to: "deck",
                  position: "top",
                  cards: answer?.kind === "cards" ? answer.cards : [],
                  reveal: "none",
                }),
              ),
            ),
        },
      ],
    },
  );
  expect(g.s.players.A.epoch).toBe(epoch + 1);
  expect(g.s.players.A.deck[0]).toBe("A:2");
  expect(g.s.events).toContainEqual({ type: "handCardTop", seat: "A" });
  for (const role of observers) {
    const view = readMatch(g.s, role, g.scripts);
    expect(JSON.stringify(view)).not.toMatch(/handCardTop|A:2|handCardBottom/);
  }
});
it("Surfer switches even if already holding five; fills otherwise without a bench", () => {
  const t = source("GC-001585"),
    m = basic("M76b bench");
  testGame(
    [dummy, t, m],
    [
      pass,
      pass,
      play(t),
      host(),
      check((s) => expect(pokemon(s, s.players.A.active!).name).toBe(m.name)),
    ],
    { bench: { A: [2] } },
  );
  testGame(
    [dummy, t, discardAny, G, G],
    [pass, pass, play(discardAny), handSelect(G), attach(G), play(t), handSize(5)],
  );
});

// W3 passive cards: public transition, cold audit and replay through testGame.
it.each([
  [true, false],
  [false, false],
  [true, true],
] as const)("Briar exact two opponent prizes: tera=%s expired=%s", (tera, expired) => {
  const t = source("GC-001635"),
    victim = basic("Briar double-prize victim", { hp: 10, ruleTags: ["ex"], prizes: 2 }),
    striker = basic("Briar attacker", { ruleTags: tera ? ["tera", "ex"] : [] }),
    foe = basic("Briar target", { hp: 10 });
  testGame(
    [victim, victim, striker, t],
    [
      pass,
      hit("hit"),
      { decide: ["B", { kind: "prize", slots: [0, 1] }] },
      { decide: ["A", { kind: "promote", bench: 0 }] },
      notPlayable(t),
      pass,
      hit("hit"),
      { decide: ["B", { kind: "prize", slots: [2, 3] }] },
      { decide: ["A", { kind: "promote", bench: 0 }] },
      play(t),
      ...(expired ? [pass, pass] : []),
      hit("hit"),
      check((_, g) =>
        expect(g.prompt("A")).toMatchObject({ kind: "prize", exact: tera && !expired ? 2 : 1 }),
      ),
      { decide: ["A", { kind: "prize", slots: tera && !expired ? [0, 1] : [0] }] },
      { decide: ["B", { kind: "promote", bench: 0 }] },
    ],
    { bench: { A: [1, 2], B: [1] }, B: [foe, dummy] },
  );
});
it.each([
  [0, 50, true],
  [1, 50, false],
  [0, 0, false],
] as const)("Lucky Helmet: host %s, damage %s, triggers %s", (slot, damage, trigger) => {
  const t = source("GC-001529"),
    bench = basic("Lucky Helmet bench"),
    rival = basic("Lucky Helmet opponent", {
      attacks: [
        {
          id: "helmet-hit",
          name: "helmet-hit",
          cost: [],
          damage,
          targets: { benchDamage: 50, all: true },
        },
      ],
    });
  testGame(
    [dummy, bench, t],
    [
      { handAct: (h, g) => ({ kind: "tool", card: h(cardIndex(g, t)), target: slot }) },
      pass,
      hit("helmet-hit"),
      check((s) => {
        expect(s.players.A.deck).toHaveLength(trigger ? 43 : 45);
        expect(s.players.A.active!.damageCounters).toBe(damage / 10);
      }),
    ],
    { B: [rival], bench: { A: [1] } },
  );
});

it("Mimosa returns at least one available Pokemon before the printed draw", () => {
  const t = source("GC-001395"),
    m = basic("Mimosa discarded target");
  testGame(
    [dummy, t, discardAny, m],
    [
      pass,
      pass,
      play(discardAny),
      handSelect(m),
      play(t),
      check((_, g) => expect(g.prompt("A")).toMatchObject({ min: 1, max: 1 })),
      pick(),
      handSize(8),
    ],
    { tape: [order(46)] },
  );
  testGame([dummy, t], [pass, pass, play(t), handSize(10)]);
});
it("Parasol Lady resets the hand and draws eight on the second player's first turn only", () => {
  const t = source("GC-001467");
  testGame([dummy, t], [pass, pass, play(t), handSize(4)], { tape: [order(52)] });
  testGame([dummy], [pass, play(t), check((s) => expect(s.players.B.hand).toHaveLength(8))], {
    B: [dummy, t],
    tape: [order(52)],
  });
});
it("Letter opens an exact basic-energy search only after a knockout on the opposing turn", () => {
  const t = source("GC-001414"),
    v = basic("Letter victim", { hp: 10 }),
    energy = source("GC-001784");
  testGame(
    [v, dummy, t, ...Array<CardDefinition>(13).fill(G), energy],
    [
      pass,
      hit("hit"),
      { decide: ["B", { kind: "prize", slots: [0] }] },
      { decide: ["A", { kind: "promote", bench: 0 }] },
      play(t),
      inspect,
      pick(),
      check((_, g) => expect(cardIndex(g, energy)).toBeGreaterThanOrEqual(0)),
    ],
    { B: [basic("Letter attacker")], bench: { A: [1] }, tape: [order(44)] },
  );
});

it("all 23 W3 primary prints pass schema and match independent source identity/text projection", () => {
  const gids =
    "GC-001387 GC-001394 GC-001395 GC-001414 GC-001416 GC-001420 GC-001440 GC-001444 GC-001467 GC-001468 GC-001485 GC-001487 GC-001518 GC-001529 GC-001585 GC-001621 GC-001630 GC-001635 GC-001650 GC-001653 GC-001689 GC-001717 GC-001723".split(
      " ",
    );
  const schema = packageBodySchema.pick({ prints: true, revisions: true });
  const members = gids.map((gid) => {
    const p = schema.parse(
      JSON.parse(
        readFileSync(new URL(`../../../content/source/cards/${gid}.json`, import.meta.url), "utf8"),
      ),
    );
    const def = p.revisions[0]!.definition,
      print = p.prints[0]!;
    expect(print.gameplayId).toBe(gid);
    expect(def.definitionId).toBe(gid + ".v1");
    expect(def.ruleTags?.includes("ace_spec") ?? false).toBe(
      ["GC-001518", "GC-001621", "GC-001650"].includes(gid),
    );
    return { def, print };
  });
  const bundle = {
    version: "m76b",
    definitions: Object.fromEntries(members.map(({ def }) => [def.gameplayId, def])),
    prints: Object.fromEntries(
      members.map(({ print, def }) => [print.printId, { ...print, gameplayId: def.gameplayId }]),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  const proj = members
    .sort((a, b) => comparePrintId(a.print.printId, b.print.printId))
    .map(({ def, print: p }) => [
      toCnSourceRow(p.printId),
      p.gameplayId,
      def.name,
      p.setCode,
      p.collectorNumber,
      p.text,
    ]);
  expect(createHash("sha256").update(JSON.stringify(proj)).digest("hex")).toBe(
    "78a991e3313e3c76579d88bc88583942a63cd2fa3ffac507c7d90375c9bf941d",
  );
});
