import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { expandDeck } from "@open-poke-dojo/cards";
import { createMatch, findScriptResolutionErrors, splitMixSeed } from "@open-poke-dojo/engine";
import { materialize, validateDeckForFormat } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { playPair } from "../src/play.js";
import { deck } from "./batch-fixture.js";
import { derived, format, profile, release } from "./m51a-fixture.js";

const reused = [
  "cn:13084",
  "cn:13085",
  "cn:13093",
  "cn:13108",
  "cn:13116",
  "cn:13119",
  "cn:13121",
  "cn:13124",
  "cn:13129",
];
const added = [
  "cn:13079",
  "cn:13081",
  "cn:13087",
  "cn:13088",
  "cn:13089",
  "cn:13091",
  "cn:13094",
  "cn:13095",
  "cn:13097",
  "cn:13098",
  "cn:13102",
  "cn:13103",
  "cn:13105",
  "cn:13106",
];
const newlyAdmitted = [
  "cn:13082",
  "cn:13083",
  "cn:13086",
  "cn:13090",
  "cn:13092",
  "cn:13096",
  "cn:13099",
  "cn:13100",
  "cn:13101",
  "cn:13104",
  "cn:13107",
  "cn:13109",
  "cn:13110",
  "cn:13114",
  "cn:13115",
  "cn:13127",
  "cn:13128",
];
const graduated = [
  "cn:13080",
  "cn:13111",
  "cn:13112",
  "cn:13113",
  "cn:13117",
  "cn:13118",
  "cn:13120",
  "cn:13122",
  "cn:13123",
  "cn:13125",
  "cn:13126",
];

const presets = release.presets.filter((p) => p.format === format);
function probe(print: string) {
  const A = deck(["cn:13094", print], [], "cn:12655");
  const B = deck(["cn:13094"], [], "cn:12655");
  return {
    content: profile.content,
    rules: { ...profile.rules, strictCombinationAdmission: true },
    decks: { A, B },
    matchId: "csve1c2-admission",
    random: { version: "xoshiro128ss-v1" as const, seed: splitMixSeed(42) },
  };
}

test("all 51 primary-product prints are accounted for exactly once, apart from the eight shared basic energies", () => {
  const all = [...reused, ...added, ...newlyAdmitted, ...graduated].sort(comparePrintId);
  expect(all).toEqual(Array.from({ length: 51 }, (_, i) => "cn:" + (13079 + i)));
  expect(reused).toHaveLength(9);
  expect(added).toHaveLength(14);
  expect(newlyAdmitted).toHaveLength(17);
  expect(graduated).toHaveLength(11);
  const prints = Object.keys(profile.content.prints).sort(comparePrintId);
  expect(prints).toHaveLength(149);
  expect(prints).toEqual(
    expect.arrayContaining([
      ...Array.from({ length: 8 }, (_, i) => "cn:" + (12651 + i)),
      ...reused,
      ...added,
      ...newlyAdmitted,
      ...graduated,
    ]),
  );
  expect(derived.body.formats.find((f) => f.id === format)).toMatchObject({
    eraId: "CSVE1C2",
    startsOn: "2025-04-18",
    legalMarks: ["E", "F", "G"],
  });
});

test("the previous policy and practice memberships, exact bindings and starter rosters stay intact", () => {
  const historicIds = [
    "era-csv3c",
    "era-cs6ac-cs6bc",
    "era-cs4ac-cs4bc",
    "era-cs2.5c",
    "era-m4-stress-practice",
  ];
  const historicFormats = historicIds.map((id) => derived.body.formats.find((f) => f.id === id)!);
  const historicRosters = derived.lock.rosters.filter((p) => historicIds.includes(p.format));
  expect(historicFormats.map((f) => f.playablePrintIds.length)).toEqual([157, 237, 47, 51, 32]);
  expect(historicRosters).toHaveLength(8);
  const std = derived.body.formats.find((f) => f.id === "standard")!;
  expect(std.playablePrintIds.length).toBeGreaterThanOrEqual(78);
  const standard = derived.lock.rosters.filter((p) => p.format === "standard");
  expect(standard).toHaveLength(19);
  expect(standard.map((p) => p.id)).toEqual(
    release.presets.filter((p) => p.format === "standard").map((p) => p.id),
  );
});

test("all 51 reviewed primary prints admit strict opening while out-of-product prints stay absent", () => {
  expect(profile.content.unresolvedCombinations).toEqual([]);
  const outsider = probe("cn:999999");
  expect(profile.catalog["cn:999999"]).toBeUndefined();
  expect(
    materialize(outsider.content, outsider.rules, outsider.decks, DEFAULT_RULE_SCRIPTS),
  ).toBeNull();
  expect(() => createMatch(outsider, DEFAULT_RULE_SCRIPTS)).toThrow("invalid deck");
  for (const id of [...reused, ...added, ...newlyAdmitted, ...graduated]) {
    const config = probe(id);
    expect(
      materialize(config.content, config.rules, config.decks, DEFAULT_RULE_SCRIPTS),
      String(id),
    ).not.toBeNull();
    expect(createMatch(config, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
  }
});

test("both authored 60-card practice decks pass product-scoped admission and the package audit", () => {
  expect(presets.map((p) => p.id)).toEqual(["csve1c2-fusion", "csve1c2-lightning"]);
  const rosterPrints = presets.flatMap((p) => expandDeck(p.cards));
  expect(rosterPrints).toEqual(expect.arrayContaining(graduated));
  const lightning = expandDeck(presets[1]!.cards);
  expect(lightning).toEqual(
    expect.arrayContaining(["cn:13081", "cn:13082", "cn:13083", "cn:13126"]),
  );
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

test("the two CSVE1C2 practice decks finish and replay with policies following both swapped seats", () => {
  const [a, b] = presets.map((p) => p.id);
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
}, 120_000);
