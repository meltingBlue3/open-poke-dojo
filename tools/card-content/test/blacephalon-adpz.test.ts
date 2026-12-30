import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parseDeckList } from "@open-poke-dojo/cards/client";
import { expandDeck } from "@open-poke-dojo/cards";
import { compileEligibility } from "@open-poke-dojo/format-policy";
import { authoringInput } from "../src/authoring.js";
import { authoringSchema } from "../src/membership-schema.js";
import { deriveMembership } from "../src/membership.js";
import { readPackage, sha256 } from "../src/index.js";
import { playPair } from "../src/play.js";
import { fileURLToPath } from "node:url";

const path = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
const load = (id: string) =>
  readPackage(readFileSync(path("../../../content/packages/" + id + ".json")), sha256);
const pkg = load("cn-multi-7.3-d"),
  old = load("cn-multi-7.3-c"),
  era = "era-blacephalon-adpz-abcd";
const profile = pkg.profiles[era]!,
  decks = ["blacephalon-historic", "adpz-historic"] as const;
const data = authoringSchema.parse(authoringInput(path("../../../content/source")));

test("both original deck exports reproduce the exact 25 print/count pairs without substituting any modern Energy, and prior public pools remain unchanged", () => {
  expect(pkg.formats).toEqual([...old.formats, era]);
  expect(pkg.presets.slice(0, 9)).toEqual(old.presets);
  for (const f of old.formats) {
    expect(pkg.profiles[f]!.catalog).toEqual(old.profiles[f]!.catalog);
    expect(pkg.profiles[f]!.content.definitions).toEqual(old.profiles[f]!.content.definitions);
  }
  const union = new Set<string>();
  for (const d of decks) {
    const fixture = readFileSync(path("./fixtures/" + d + ".txt"), "utf8"),
      preset = pkg.presets.find((x) => x.id === d)!;
    expect(preset.cards).toHaveLength(25);
    expect(expandDeck(preset.cards)).toHaveLength(60);
    expect(parseDeckList(fixture, profile.catalog, era)).toEqual({
      cards: preset.cards,
      substitutions: [],
    });
    for (const p of preset.cards) union.add(p.printId);
    for (const f of old.formats)
      expect(() => parseDeckList(fixture, pkg.profiles[f]!.catalog, f)).toThrow();
  }
  expect(union.size).toBe(43);
  expect(Object.keys(profile.catalog)).toHaveLength(51);
  expect(profile.catalog["cn:4491"]).toMatchObject({
    name: "苍响V",
    gameplayId: "Y546.4491",
    attacksSummary: [{ id: "E0357" }],
  });
  expect(pkg.profiles["era-tag-team-cde"]!.catalog["cn:7318"]).toMatchObject({
    name: "苍响V",
    gameplayId: "Y546",
    attacksSummary: [{ id: "E4439" }],
  });
  expect(profile.rules).toMatchObject({
    toolsAreItems: true,
    firstTurn: { attack: false, supporter: false },
  });
});
test("all eight late practice arts have direct witnesses, while adding a forbidden print to a roster cannot grant legality", () => {
  const policy = data.eligibility.policies.find(
    (p) => p.id === "dojo-source-blacephalon-adpz-abcd",
  )!;
  const facts = data.eligibility.facts.map((f) => f.facts),
    run = compileEligibility(policy, facts);
  for (const link of policy.practiceReprints) {
    expect(run(link.print.key, "2023-11-09", "practice").decision.reason).toBe(
      "reviewed_catalog_practice_reprint",
    );
    expect(run(link.print.key, "2023-11-09", "tournament").decision.verdict).not.toBe("legal");
  }
  expect(policy.practiceReprints).toHaveLength(8);
  const known = data.eligibility.facts.find((f) => f.printId === "cn:3427")!.facts;
  const sample = (name: string, attacks?: { observed: string[]; complete: boolean }) => {
    const card = { ...known, name, ...(attacks ? { attacks } : {}) };
    return compileEligibility(policy, [card])(card.key, "2023-11-09", "practice").decision;
  };
  expect(sample("花舞鸟GX").verdict).toBe("legal");
  expect(sample("花舞鸟").reason).toBe("possible_ban");
  expect(sample("花舞鸟", { observed: ["奇异之舞"], complete: true }).reason).toBe("banned");
  expect(sample("花舞鸟", { observed: ["其他招式"], complete: true }).verdict).toBe("legal");
  for (const name of [
    "古兹马",
    "阿塞萝拉",
    "布尔美丽",
    "全满药",
    "高级球",
    "改造之锤",
    "反击捕捉器",
    "双重无色能量",
  ])
    expect(sample(name).reason).toBe("banned");
  expect(sample("超强捕捉器").verdict).toBe("legal");
  const mutated = structuredClone(data);
  mutated.eligibility.facts.find((f) => f.printId === "cn:3427")!.facts.name = "反击捕捉器";
  expect(
    deriveMembership(mutated).body.formats.find((f) => f.id === "era-cs2.5c")!.playablePrintIds,
  ).not.toContain(3427);
});
test("actual packages play to a terminal decision with stable replays in both seats", () => {
  const outcomes = playPair(pkg, 42, ...decks);
  expect(outcomes.games).toHaveLength(2);
  for (const game of outcomes.games) {
    expect(game.replay).toBe("verified");
    expect(game.turns).toBeGreaterThan(2);
  }
}, 120000);
