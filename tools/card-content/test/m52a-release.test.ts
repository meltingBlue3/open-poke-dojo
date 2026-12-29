import { setTimeout } from "node:timers/promises";
import { afterEach, expect, test } from "vitest";
import { expandDeck } from "@open-poke-dojo/cards";
import { createMatch, findScriptResolutionErrors, splitMixSeed } from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS, materialize, validateDeckForFormat } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { playPair } from "../src/play.js";
import { deck } from "./batch-fixture.js";
import { derived, format, profile, release } from "./m52a-fixture.js";

const admittedPrints = Array.from({ length: 141 }, (_, i) => 5184 + i).filter((id) => id !== 5312);
const reused = ["P765", "Y584", "Y587", "Y595", "Y598"];
const added = [
  "P824",
  "P825",
  "Y577",
  "Y552",
  "P170",
  "Y579",
  "P848",
  "P849",
  "P035",
  "P854",
  "Y509",
  "P863",
  "P163",
  "Y197",
  "Y589",
  "Y590",
  "Y592",
  "P702",
  "P659",
  "P855",
  "P349",
  "P350",
  "P821",
  "P822",
  "Y585",
  "P840",
  "P841",
  "Y578",
  "Y594",
  "Y575",
  "Y576",
  "Y580",
  "Y581",
  "P036",
  "P842",
  "P109",
  "Y582",
  "Y593",
  "P823",
  "Y596",
  "Y597",
  "Y583",
  "P826",
  "P866",
  "P171",
  "P164",
  "P660",
  "Y586",
  "Y588",
  "Y591",
];
const basic = Array.from({ length: 8 }, (_, i) => i + 10);
const presets = release.presets.filter((p) => p.format === format);

test("all 140 verified CS1.5C faces of 55 identities and eight same-era basic energies remain admitted under mounted source-policy", () => {
  const prints = Object.keys(profile.content.prints)
    .map(Number)
    .sort((a, b) => a - b);
  expect(admittedPrints).toHaveLength(140);
  expect(prints).toHaveLength(212);
  expect(prints).toEqual(expect.arrayContaining([...basic, ...admittedPrints]));
  expect(prints).not.toContain(5312);
  expect(Object.keys(profile.content.definitions)).toEqual(
    expect.arrayContaining([
      ...reused,
      ...added,
      ...Array.from({ length: 8 }, (_, i) => "Y" + (457 + i)),
    ]),
  );
  expect(derived.body.formats.find((f) => f.id === format)).toMatchObject({
    eraId: "CS1.5C",
    startsOn: "2023-06-28",
    legalMarks: ["A", "B", "C", "D"],
    toolsAreItems: true,
  });
  expect(profile.content.unresolvedCombinations).toEqual([]);
});

test("all previous historical memberships, their ordered rosters, print counts and definition revisions stay intact", () => {
  const previous = new Set([
    "era-csv3c",
    "era-csve1c2",
    "era-cs6ac-cs6bc",
    "era-cs4ac-cs4bc",
    "era-cs2.5c",
    "era-m4-stress-practice",
  ]);
  const oldFormats = derived.body.formats.filter((f) => previous.has(f.id));
  const oldRosters = derived.lock.rosters.filter((p) => previous.has(p.format));
  expect(oldFormats).toHaveLength(6);
  expect(oldRosters).toHaveLength(10);
  const std = derived.body.formats.find((f) => f.id === "standard")!;
  expect(std.playablePrintIds.length).toBeGreaterThanOrEqual(78);
  const standardIds = derived.lock.rosters.filter((p) => p.format === "standard").map((p) => p.id);
  expect(standardIds.slice(0, 6)).toEqual([
    "dragapult-ex",
    "gardevoir-ex",
    "marnie-grimmsnarl-ex",
    "csvm2ac-raging-bolt",
    "csvm2bc-dragapult",
    "csvm2cc-gholdengo",
  ]);
  expect(standardIds.slice(6)).toEqual([
    "std-charizard-pidgeot",
    "std-miraidon-future",
    "std-chien-pao-baxcalibur",
    "std-terapagos-area-zero",
    "std-festival-lead",
    "std-team-rocket-mewtwo",
    "std-cynthia-garchomp",
    "std-gholdengo-genesect",
    "std-eevee-toolbox",
    "std-n-zoroark-ex",
    "std-raging-bolt-toolbox",
    "std-archaludon",
    "std-ethan-typhlosion",
  ]);
  expect(derived.lock.schemaVersion).toBe(2);
  expect(derived.lock.lockedPrintsCount).toBeGreaterThanOrEqual(291);
  expect(derived.lock.lockedRevisionsCount).toBeGreaterThanOrEqual(240);
});

test("all admitted print faces can enter strict opening; deferred prints are outside the practice pool", () => {
  for (const id of Array.from({ length: 141 }, (_, i) => 5184 + i)) {
    const config = {
      content: profile.content,
      rules: { ...profile.rules, strictCombinationAdmission: true },
      decks: { A: deck([5186, id], [], 14), B: deck([5186], [], 14) },
      matchId: "cs1-5c-admission",
      random: { version: "xoshiro128ss-v1" as const, seed: splitMixSeed(42) },
    };
    if (admittedPrints.includes(id)) {
      expect(
        materialize(config.content, config.rules, config.decks, DEFAULT_RULE_SCRIPTS),
        String(id),
      ).not.toBeNull();
      expect(createMatch(config, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
    } else {
      expect(
        materialize(config.content, config.rules, config.decks, DEFAULT_RULE_SCRIPTS),
      ).toBeNull();
      expect(() => createMatch(config, DEFAULT_RULE_SCRIPTS)).toThrow("invalid deck");
    }
  }
});

test("all four 60-card rosters pass membership and package audit", () => {
  expect(presets.map((p) => p.id)).toEqual([
    "cs1-5c-lightning",
    "cs1-5c-grass-metal",
    "cs1-5c-mad-party",
    "cs1-5c-gas-corviknight",
  ]);
  for (const p of presets) {
    expect(expandDeck(p.cards)).toHaveLength(60);
    expect(validateDeckForFormat(p.cards, profile.content, profile.rules, format).legal).toBe(true);
  }
  expect(findScriptResolutionErrors(profile.content, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  expect(auditContentBundle(profile.content, profile.catalog, presets, profile.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
});

// Give the worker a complete event-loop turn for pending IPC between CPU-only simulations.
afterEach(() => setTimeout(0));

test.each(["cs1-5c-grass-metal", "cs1-5c-mad-party", "cs1-5c-gas-corviknight"])(
  "practice roster %s finishes in swapped seats with step invariants and replay verification",
  (b) => {
    const a = "cs1-5c-lightning";
    const { games } = playPair(release, 42, a, b);
    expect(games.map((g) => [g.A, g.B, g.replay])).toEqual([
      [a, b, "verified"],
      [b, a, "verified"],
    ]);
    for (const g of games) {
      expect(g.turns).toBeGreaterThan(1);
      expect(g.commits).toBeGreaterThan(g.turns);
      expect(g.reason).not.toBe("concession");
    }
  },
  120_000,
);
