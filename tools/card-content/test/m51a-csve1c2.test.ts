import { expect, test } from "vitest";
import { canonicalBytes, expandDeck } from "@open-poke-dojo/cards";
import { createMatch, findBehaviorResolutionErrors, splitMixSeed } from "@open-poke-dojo/engine";
import { materialize, validateDeckForFormat } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { sha256 } from "../src/hash.js";
import { playPair } from "../src/play.js";
import { deck } from "./batch-fixture.js";
import { derived, format, profile, release } from "./m51a-fixture.js";

const reused = [13084, 13085, 13093, 13108, 13116, 13119, 13121, 13124, 13129];
const added = [
  13079, 13081, 13087, 13088, 13089, 13091, 13094, 13095, 13097, 13098, 13102, 13103, 13105, 13106,
];
const newlyAdmitted = [
  13082, 13083, 13086, 13090, 13092, 13096, 13099, 13100, 13101, 13104, 13107, 13109, 13110, 13114,
  13115, 13127, 13128,
];
const graduated = [13080, 13111, 13112, 13113, 13117, 13118, 13120, 13122, 13123, 13125, 13126];

const presets = release.presets.filter((p) => p.format === format);
function probe(print: number) {
  const A = deck([13094, print], [], 12655);
  const B = deck([13094], [], 12655);
  return {
    content: profile.content,
    rules: { ...profile.rules, strictCombinationAdmission: true },
    decks: { A, B },
    matchId: "csve1c2-admission",
    random: { version: "xoshiro128ss-v1" as const, seed: splitMixSeed(42) },
  };
}

test("all 51 primary-product prints are accounted for exactly once, apart from the eight shared basic energies", () => {
  const all = [...reused, ...added, ...newlyAdmitted, ...graduated].sort((a, b) => a - b);
  expect(all).toEqual(Array.from({ length: 51 }, (_, i) => 13079 + i));
  expect(reused).toHaveLength(9);
  expect(added).toHaveLength(14);
  expect(newlyAdmitted).toHaveLength(17);
  expect(graduated).toHaveLength(11);
  expect(
    Object.keys(profile.content.prints)
      .map(Number)
      .sort((a, b) => a - b),
  ).toEqual(
    [
      ...Array.from({ length: 8 }, (_, i) => 12651 + i),
      ...reused,
      ...added,
      ...newlyAdmitted,
      ...graduated,
    ].sort((a, b) => a - b),
  );
  expect(derived.body.formats.find((f) => f.id === format)).toMatchObject({
    eraId: "CSVE1C2",
    startsOn: "2025-04-18",
    legalMarks: ["E", "F", "G"],
  });
});

test("the six previous policy and practice memberships, exact bindings and starter rosters stay pinned", () => {
  // da2724e: canonical hashes include all previous membership evidence, rules and print IDs.
  const previous = new Set([
    "standard",
    "era-csv3c",
    "era-lugia-mew",
    "era-tag-team-cde",
    "era-blacephalon-adpz-abcd",
    "era-m4-stress-practice",
  ]);
  const oldFormats = derived.lock.formats.filter((f) => previous.has(f.id));
  const oldRosters = derived.lock.rosters.filter((p) => previous.has(p.format));
  expect(oldFormats).toHaveLength(6);
  expect(sha256(canonicalBytes(oldFormats))).toBe(
    "52d5406f357fa0f8a12e9efcf99afe1ef024b7815b4caca16acad013f6acb47d",
  );
  expect(sha256(canonicalBytes(oldRosters))).toBe(
    "1c9a3a083ad7ff1fb4344c986817bcdf9b14dee912c7bcc4a866cb2650d337ad",
  );
});

test("all 51 reviewed primary prints admit strict opening while out-of-product prints stay absent", () => {
  expect(profile.content.unresolvedCombinations).toEqual([]);
  const outsider = probe(999999);
  expect(profile.catalog[999999]).toBeUndefined();
  expect(materialize(outsider.content, outsider.rules, outsider.decks)).toBeNull();
  expect(() => createMatch(outsider)).toThrow("invalid deck");
  for (const id of [...reused, ...added, ...newlyAdmitted, ...graduated]) {
    const config = probe(id);
    expect(materialize(config.content, config.rules, config.decks), String(id)).not.toBeNull();
    expect(createMatch(config).status).toBe("candidate");
  }
});

test("both authored 60-card practice decks pass product-scoped admission and the package audit", () => {
  expect(presets.map((p) => p.id)).toEqual(["csve1c2-fusion", "csve1c2-lightning"]);
  const rosterPrints = presets.flatMap((p) => expandDeck(p.cards));
  expect(rosterPrints).toEqual(expect.arrayContaining(graduated));
  const lightning = expandDeck(presets[1]!.cards);
  expect(lightning).toEqual(expect.arrayContaining([13081, 13082, 13083, 13126]));
  for (const p of presets) {
    expect(expandDeck(p.cards)).toHaveLength(60);
    expect(validateDeckForFormat(p.cards, profile.content, profile.rules, format).legal).toBe(true);
  }
  expect(findBehaviorResolutionErrors(profile.content)).toEqual([]);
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
