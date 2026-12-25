import { expect, test } from "vitest";
import { canonicalBytes, expandDeck } from "@open-poke-dojo/cards";
import { createMatch, findBehaviorResolutionErrors, splitMixSeed } from "@open-poke-dojo/engine";
import { DEFAULT_RULES_BEHAVIORS, materialize, validateDeckForFormat } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { sha256 } from "../src/hash.js";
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

test("admission is restricted to all 140 verified CS1.5C faces of 55 identities and eight same-era basic energies", () => {
  const prints = Object.keys(profile.content.prints)
    .map(Number)
    .sort((a, b) => a - b);
  expect(admittedPrints).toHaveLength(140);
  expect(prints).toEqual([...basic, ...admittedPrints]);
  expect(Object.keys(profile.content.definitions).sort()).toEqual(
    [...reused, ...added, ...Array.from({ length: 8 }, (_, i) => "Y" + (457 + i))].sort(),
  );
  expect(derived.body.formats.find((f) => f.id === format)).toMatchObject({
    eraId: "CS1.5C",
    startsOn: "2023-06-28",
    legalMarks: ["D"],
    toolsAreItems: true,
  });
  expect(profile.content.unresolvedCombinations).toEqual([]);
});

test("all seven previous memberships, their ordered rosters, print hashes and definition revisions remain pinned to 5695445", () => {
  const oldFormats = derived.lock.formats.filter((f) => f.id !== format);
  const oldRosters = derived.lock.rosters.filter((p) => p.format !== format);
  expect(oldFormats).toHaveLength(7);
  expect(sha256(canonicalBytes(oldFormats))).toBe(
    "e971adb3cefd1a7013ade48cb7faf95ab29c60c8e6f90c9e854ea25bc56e384d",
  );
  expect(oldRosters).toHaveLength(13);
  expect(sha256(canonicalBytes(oldRosters))).toBe(
    "c76b2f73c55507a2b1412624340e8d587acead543b9465ea95249104b9a46460",
  );
  const oldPrints = new Set(oldFormats.flatMap((f) => f.playablePrintIds));
  const oldRevisions = new Set(oldFormats.flatMap((f) => Object.values(f.bindings)));
  expect(oldPrints.size).toBe(291);
  expect(oldRevisions.size).toBe(240);
  const hashes = (pin: Record<string, string>, ids: Set<string | number>) =>
    Object.fromEntries(Object.entries(pin).filter(([id]) => ids.has(id) || ids.has(Number(id))));
  expect(sha256(canonicalBytes(hashes(derived.lock.printSha256, oldPrints)))).toBe(
    "5a800eff683ea4ee59cb642cfaad0a10fbc70e669ab225fa5a74cd836ed44d93",
  );
  expect(sha256(canonicalBytes(hashes(derived.lock.revisionSha256, oldRevisions)))).toBe(
    "462b2d37121d6f6b366a321715b3b1e1b3895a1175583235496479dd6395c838",
  );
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
        materialize(config.content, config.rules, config.decks, DEFAULT_RULES_BEHAVIORS),
        String(id),
      ).not.toBeNull();
      expect(createMatch(config, DEFAULT_RULES_BEHAVIORS).status).toBe("candidate");
    } else {
      expect(
        materialize(config.content, config.rules, config.decks, DEFAULT_RULES_BEHAVIORS),
      ).toBeNull();
      expect(() => createMatch(config, DEFAULT_RULES_BEHAVIORS)).toThrow("invalid deck");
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
  expect(findBehaviorResolutionErrors(profile.content, undefined, DEFAULT_RULES_BEHAVIORS)).toEqual(
    [],
  );
  expect(auditContentBundle(profile.content, profile.catalog, presets, profile.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
});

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
