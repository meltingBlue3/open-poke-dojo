import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  scriptId,
  Energy,
  readMatch,
  findScriptResolutionErrors,
  queryEffectiveAbilities,
  type CardDefinition,
  type RuleTag,
} from "@open-poke-dojo/engine";
import { packageBodySchema } from "../../cards/src/index.js";
import { rulesPosition, DEFAULT_RULE_SCRIPTS } from "../src/index.js";
import { basic, identity, observers, slot } from "./duel.js";
import {
  testGame,
  source,
  check,
  dummy,
  attach,
  G,
  pass,
  play,
  notPlayable,
  drain,
  prompt,
  pick,
  hit,
  opt,
  host,
  cardIndex,
} from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const snow = source("GC-001448"),
  training = source("GC-001596"),
  kieran = source("GC-001587"),
  rika = source("GC-001465"),
  academy = source("GC-001546"),
  tower = source("GC-001704");
const field = (c: CardDefinition): ScenarioStep => ({
  handAct: (hand, g) => ({ kind: "stadium", card: hand(cardIndex(g, c)) }),
});
const use = { act: { kind: "use_stadium" } } as const;

it("Snowy Mountain sees both players' basic and special energy on the correct host, never tools", () => {
  const energy = source("GC-001542"),
    tool = source("GC-001399");
  const g = testGame(
    [dummy, snow, G, tool],
    [
      field(snow),
      { handAct: (hand, g) => ({ kind: "tool", card: hand(cardIndex(g, tool)), target: 0 }) },
      attach(G),
      check((s) => expect(s.players.A.active!.damageCounters).toBe(2)),
      pass,
      attach(energy, 1),
    ],
    { B: [dummy, dummy, energy], bench: { B: [1] } },
  );
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(2);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});
it("Snowy Mountain excludes Water and evaluates the current stage after evolution", () => {
  const water = basic("water", { attribute: Energy.Water });
  const next = basic("next", { stage: "stage1", basic: false, evolvesFrom: water.name });
  const g = testGame(
    [water, snow, G, G, next],
    [
      field(snow),
      attach(G),
      pass,
      pass,
      { handAct: (hand, g) => ({ kind: "evolve", card: hand(cardIndex(g, next)), target: 0 }) },
      attach(G),
    ],
  );
  expect(g.s.players.A.active!.damageCounters).toBe(0);
});
it.each(["ex", "V", "VSTAR", "VMAX", "V-UNION", "GX", "EX", "ancient"] as RuleTag[])(
  "Training and Kieran check the defending %s at D2 with separate trait sets",
  (tag) => {
    const foe = basic("foe-" + tag, { hp: 500, ruleTags: [tag] });
    const g = testGame(
      [dummy, training, kieran],
      [
        pass,
        pass,
        play(training),
        hit("hit"),
        pass,
        play(kieran),
        check((_, g) => expect(g.prompt("A").options).toEqual([1])),
        opt(1),
        hit("hit"),
        pass,
        hit("hit"),
      ],
      { B: [foe] },
    );
    const d = g.s.events.filter((e) => e.type === "damage").map((e) => e.trace.D2);
    expect(d).toEqual([
      tag === "ex" ? 50 : 10,
      ["ex", "V", "VMAX", "VSTAR", "V-UNION"].includes(tag) ? 40 : 10,
      10,
    ]);
  },
);
it("Kieran allows choosing the bench and omits the boost on that branch", () => {
  const next = basic("next");
  const g = testGame(
    [dummy, kieran, next],
    [pass, pass, play(kieran), opt(0), host(), hit("hit")],
    { B: [basic("foe", { ruleTags: ["ex"] })], bench: { A: [2] } },
  );
  expect(g.s.players.A.active!.layers[0]!.card).toBe("A:2");
  expect(g.s.players.B.active!.damageCounters).toBe(1);
});
it("Training follows a gusted opponent before weakness and does not snapshot the old defender", () => {
  const gust: CardDefinition = {
    ...identity("gust"),
    category: "trainer",
    subtype: "item",
    requires: "opponent_bench",
    effect: [{ kind: "switch_active", side: "opponent", target: "active" }],
  };
  const ex = basic("ex", {
    hp: 250,
    ruleTags: ["ex"],
    weakness: { attribute: Energy.Psychic, factor: 2 },
  });
  const g = testGame(
    [dummy, training, gust],
    [pass, pass, play(training), play(gust), host(), hit("hit")],
    { B: [dummy, ex], bench: { B: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(10);
});

it("Rika privately offers just four, takes two and shuffles only the remaining pair to the bottom", () => {
  const before: string[] = [];
  const g = testGame(
    [dummy, rika],
    [
      pass,
      pass,
      play(rika),
      prompt((p, g) => {
        before.push(...g.s.players.A.deck);
        expect(p).toMatchObject({ kind: "select_cards", min: 2, max: 2, exact: 2 });
        expect(p.candidates).toHaveLength(4);
        for (const o of observers.slice(1)) {
          const v = readMatch(g.s, o, g.scripts);
          expect(v).toMatchObject({ viewing: null, prompt: null });
          expect(JSON.stringify(v)).not.toContain("searchRef");
        }
        return { kind: "select_cards", cards: [String(p.options[3]), String(p.options[1])] };
      }),
    ],
    { tape: [[1, 0]] },
  );
  expect(g.s.players.A.deck).toEqual([...before.slice(4), before[2], before[0]]);
  expect(g.s.players.A.hand).toEqual(expect.arrayContaining([before[1], before[3]]));
  expect(g.s.random.records.filter((r) => r.purpose === "shuffle-subset-A")).toHaveLength(1);
  for (const o of observers)
    expect(JSON.stringify(readMatch(g.s, o, g.scripts))).not.toMatch(
      /deckSubsetShuffled|shuffle-subset|A:1[5-8]/,
    );
});
it.each([1, 2, 3])("Rika resolves a short deck of %i without an unnecessary shuffle", (n) => {
  const draw: CardDefinition = {
    ...identity("reduce"),
    category: "trainer",
    subtype: "item",
    requires: "deck",
    effect: [{ kind: "draw_cards", count: 45 - n }],
  };
  const g = testGame(
    [dummy, rika, draw],
    [
      pass,
      pass,
      play(draw),
      play(rika),
      check((s, g) => {
        expect(s.players.A.deck).toHaveLength(n);
        expect(g.prompt("A").exact).toBe(Math.min(n, 2));
      }),
      pick(Math.min(n, 2)),
    ],
  );
  expect(g.s.players.A.deck).toHaveLength(Math.max(0, n - 2));
  expect(g.s.random.records.some((r) => r.purpose === "shuffle-subset-A")).toBe(false);
});
it("Rika cannot be played from an empty deck", () => {
  const empty = drain("self");
  testGame([dummy, empty, rika], [pass, pass, play(empty), notPlayable(rika)]);
});
it("Night Academy is once per turn for either player with a private top card and rotated refs", () => {
  let epoch = 0;
  const g = testGame(
    [dummy, academy, G],
    [
      field(academy),
      use,
      check((s, g) => {
        epoch = s.players.A.epoch;
        for (const o of observers.slice(1))
          expect(readMatch(s, o, g.scripts)).toMatchObject({ prompt: null, viewing: null });
      }),
      prompt((_, g) => ({ kind: "select_cards", cards: [g.hand(cardIndex(g, G))] })),
      check((s, g) => {
        expect(s.players.A.deck[0]).toBe("A:2");
        expect(s.players.A.epoch).toBe(epoch + 1);
        expect(g.actions()).not.toContainEqual(use.act);
      }),
      pass,
      use,
      prompt((p) => ({ kind: "select_cards", cards: [String(p.options[0])] }), "B"),
      pass,
      check((s, g) => {
        expect(s.players.A.hand).toContain("A:2");
        expect(g.actions()).toContainEqual(use.act);
      }),
    ],
  );
  expect(g.s.events.filter((e) => e.type === "handCardTop")).toHaveLength(2);
  for (const o of observers)
    expect(JSON.stringify(readMatch(g.s, o, g.scripts))).not.toMatch(/handCardTop|A:2|B:1/);
});
it("Watchtower suppresses both boards including granted slots, and only while it is in play", () => {
  const ability = slot("probe.passive");
  const white = basic("white", {
    attribute: Energy.Colorless,
    ruleTags: ["V"],
    abilities: [ability],
  });
  const purple = basic("purple", { abilities: [ability] });
  const grant: CardDefinition = {
    ...identity("tool ability"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    grant: ability,
  };
  const counts = (x: number, y: number) =>
    check((s, g) => {
      const pos = rulesPosition(s, g.scripts);
      const hosts = [
        s.players.A.active!,
        s.players.A.bench[0]!,
        s.players.B.active!,
        s.players.B.bench[0]!,
      ];
      expect(hosts.map((h) => queryEffectiveAbilities(pos, h).length)).toEqual([x, 1, 1, y]);
    });
  testGame(
    [white, tower, purple, grant],
    [
      { handAct: (h, g) => ({ kind: "tool", card: h(cardIndex(g, grant)), target: 0 }) },
      counts(2, 1),
      field(tower),
      counts(0, 0),
      pass,
      field(snow),
      counts(2, 1),
    ],
    {
      B: [purple, white, snow],
      bench: { A: [2], B: [1] },
      scripts: [{ id: scriptId(ability.script)! }],
    },
  );
});

it("the 14 resolved definitions and 56 unique prints match the independent SQLite projection", () => {
  const gids =
    "GC-001448 GC-001596 GC-001587 GC-001497 GC-001465 GC-001546 GC-001542 GC-001595 GC-001707 GC-001439 GC-001455 GC-001399 GC-001579 GC-001704".split(
      " ",
    );
  const schema = packageBodySchema.pick({ prints: true, revisions: true });
  const members = gids.flatMap((gid) => {
    const sh = schema.parse(
      JSON.parse(
        readFileSync(new URL(`../../../content/source/cards/${gid}.json`, import.meta.url), "utf8"),
      ),
    );
    const def = sh.revisions[0]!.definition;
    expect(def.definitionId).toBe(gid + ".v1");
    expect(def.ruleTags?.includes("ace_spec") ?? false).toBe(gid === "GC-001595");
    return sh.prints.map((print) => {
      expect(print.gameplayId).toBe(gid);
      return { def, print };
    });
  });
  const bundle = {
    version: "m77",
    definitions: Object.fromEntries(members.map(({ def }) => [def.gameplayId, def])),
    prints: Object.fromEntries(
      members.map(({ print, def }) => [print.printId, { ...print, gameplayId: def.gameplayId }]),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  // M7.22b adds one Vengeful Punch. Keep all prints in the script audit and the original 56 in the digest.
  const silver = members.filter(({ print }) => print.printId === "cn:18178");
  expect(silver).toMatchObject([
    { print: { gameplayId: "GC-001439", setCode: "CSVH4aC", collectorNumber: "015/023" } },
  ]);
  const proj = members
    .filter(({ print }) => print.printId !== "cn:18178")
    .sort((a, b) => comparePrintId(a.print.printId, b.print.printId))
    .map(({ def, print: p }) => [
      toCnSourceRow(p.printId),
      p.gameplayId,
      def.name,
      p.setCode,
      p.collectorNumber,
      p.text,
    ]);
  expect(proj).toHaveLength(56);
  expect(createHash("sha256").update(JSON.stringify(proj)).digest("hex")).toBe(
    "9fdc948a94f5d4e8c9bb147c315bda5b710e16c5e7d0875b4b11e293af06c401",
  );
});
