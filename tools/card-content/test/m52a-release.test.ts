import { expect, test } from "vitest";
import { canonicalBytes, expandDeck } from "@open-poke-dojo/cards";
import { createMatch, findBehaviorResolutionErrors, splitMixSeed } from "@open-poke-dojo/engine";
import { materialize, validateDeckForFormat } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { sha256 } from "../src/hash.js";
import { playPair } from "../src/play.js";
import { deck } from "./batch-fixture.js";
import { derived, format, profile, release } from "./m52a-fixture.js";

const admittedPrints = [
  5186, 5187, 5189, 5193, 5198, 5200, 5201, 5202, 5203, 5206, 5212, 5213, 5215, 5219, 5223, 5226,
  5227, 5229, 5230, 5232, 5235, 5238, 5239, 5240, 5245, 5248, 5252, 5253, 5255, 5257, 5259, 5262,
  5264, 5266, 5269, 5272, 5274, 5275, 5277, 5278, 5279, 5280, 5281, 5286, 5290, 5292, 5293, 5294,
  5297, 5301, 5302, 5303, 5307, 5313, 5315, 5316, 5318, 5321, 5324,
];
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
];
const basic = Array.from({ length: 8 }, (_, i) => i + 10);
const presets = release.presets.filter((p) => p.format === format);

test("admission is restricted to all 59 verified CS1.5C faces of 22 identities and eight same-era basic energies", () => {
  const prints = Object.keys(profile.content.prints)
    .map(Number)
    .sort((a, b) => a - b);
  expect(admittedPrints).toHaveLength(59);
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
  for (const id of [...admittedPrints, 5184, 5234, 5312, 5185, 5191, 5209, 5211]) {
    const config = {
      content: profile.content,
      rules: { ...profile.rules, strictCombinationAdmission: true },
      decks: { A: deck([5186, id], [], 14), B: deck([5186], [], 14) },
      matchId: "cs1-5c-admission",
      random: { version: "xoshiro128ss-v1" as const, seed: splitMixSeed(42) },
    };
    if (admittedPrints.includes(id)) {
      expect(materialize(config.content, config.rules, config.decks), String(id)).not.toBeNull();
      expect(createMatch(config).status).toBe("candidate");
    } else {
      expect(materialize(config.content, config.rules, config.decks)).toBeNull();
      expect(() => createMatch(config)).toThrow("invalid deck");
    }
  }
});

test("both 60-card rosters pass membership and package audit", () => {
  expect(presets.map((p) => p.id)).toEqual(["cs1-5c-lightning", "cs1-5c-grass-metal"]);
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

test("both real practice rosters finish in swapped seats with step invariants and replay verification", () => {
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
