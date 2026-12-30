import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { legalActions, lookup, replayMatch, type MatchConfig } from "@open-poke-dojo/engine";
import { materialize } from "@open-poke-dojo/rules";
import { buildPackage, readPackage, sha256 } from "../src/index.js";
import { act, open, permutation } from "./match.js";

// Synthetic facts only. The same print is deliberately given two different effects.
const old = "era-fixture-old",
  modern = "standard";
function revision(id: string, damage: number) {
  return {
    definition: {
      gameplayId: "fixture-mon",
      definitionId: id,
      name: "测试卡",
      category: "pokemon",
      basic: true,
      stage: "basic",
      hp: 100,
      retreat: 0,
      attribute: 11,
      weakness: null,
      resistance: null,
      abilities: [],
      attacks: [{ id: "test", name: "验证", cost: [], damage }],
    },
    face: { slotText: { test: `仅供测试：${damage}点伤害` } },
  };
}
function example() {
  const profile = (id: string, selected: string) => ({
    id,
    name: id,
    ...(id === old ? { toolsAreItems: true } : {}),
    playablePrintIds: id === old ? ["cn:1", "cn:2"] : ["cn:1", "cn:2", "cn:3"],
    effectiveDefinitions: [
      { gameplayId: "fixture-mon", definitionId: selected },
      { gameplayId: "fixture-energy", definitionId: "fixture-energy.1" },
    ],
    unresolvedCombinations: [] as string[][],
  });
  return {
    version: "two-profiles-test",
    prints: [
      { printId: "cn:1", gameplayId: "fixture-energy" },
      { printId: "cn:2", gameplayId: "fixture-mon", slotText: { test: "原始印刷文字" } },
      { printId: "cn:3", gameplayId: "fixture-mon" },
      { printId: "cn:4", gameplayId: "unimplemented" },
    ],
    revisions: [
      revision("fixture-mon.1", 10),
      revision("fixture-mon.2", 30),
      {
        definition: {
          gameplayId: "fixture-energy",
          definitionId: "fixture-energy.1",
          name: "测试能量",
          category: "energy",
          basic: true,
          provides: [1],
        },
      },
    ],
    formats: [profile(old, "fixture-mon.1"), profile(modern, "fixture-mon.2")],
    presets: [],
  };
}
const rosters = () => ({
  A: ["cn:2", ...Array<string>(59).fill("cn:1")],
  B: ["cn:2", ...Array<string>(59).fill("cn:1")],
});
test("one package resolves the same print to different effective text, damage, and frozen openings", () => {
  const body = example();
  const loaded = readPackage(buildPackage(body, sha256), sha256);
  for (const [format, id, damage] of [
    [old, "fixture-mon.1", 10],
    [modern, "fixture-mon.2", 30],
  ] as const) {
    const p = loaded.profiles[format]!;
    expect(p.catalog["cn:2"]).toMatchObject({
      printId: "cn:2",
      gameplayId: "fixture-mon",
      formats: [format],
      attacksSummary: [{ damage, text: `仅供测试：${damage}点伤害` }],
    });
    expect(p.catalog["cn:4"]).toBeUndefined();
    expect(lookup(p.content, "cn:2").definitionId).toBe(id);
    const m = materialize(p.content, p.rules, rosters(), DEFAULT_RULE_SCRIPTS)!;
    expect(m.rules.format).toBe(format);
    expect(!!m.rules.toolsAreItems).toBe(format === old);
    expect(Object.keys(m.content.prints).sort()).toEqual(["cn:1", "cn:2"]);
    expect(
      Object.values(m.content.definitions)
        .map((d) => d.definitionId)
        .sort(),
    ).toEqual(["fixture-energy.1", id]);
    const config: MatchConfig = {
      matchId: "synthetic",
      content: m.content,
      rules: m.rules,
      decks: m.rosters,
      random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation()] },
    };
    const state = act(act(open(config), { kind: "pass" }), { kind: "attack", attack: "test" });
    expect(state.players.A.active!.damageCounters).toBe(damage / 10);
    const saved = JSON.parse(JSON.stringify(config)) as MatchConfig;
    expect(replayMatch(saved, state.inputs, state, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
  }
  expect(loaded.profiles[old]!.catalog).toBe(loaded.profiles[old]!.catalog);
  expect(Object.isFrozen(loaded.profiles[old]!.catalog["cn:2"]!.attacksSummary)).toBe(true);
  expect(loaded.profiles[old]!.catalog["cn:3"]).toBeUndefined();
  expect(loaded.profiles[modern]!.catalog["cn:3"]!.printId).toBe("cn:3");
  expect(loaded.profiles["era-unknown"]).toBeUndefined();
  expect(loaded.profiles[old]!.content.definitions["fixture-energy"]).toBe(
    loaded.profiles[modern]!.content.definitions["fixture-energy"],
  );
});

test("revision-specific isolation is checked before roster pruning", () => {
  const x = example();
  x.formats[0]!.unresolvedCombinations = [["fixture-mon.1"]];
  const pkg = readPackage(buildPackage(x, sha256), sha256);
  const then = pkg.profiles[old]!,
    now = pkg.profiles[modern]!;
  expect(materialize(then.content, then.rules, rosters(), DEFAULT_RULE_SCRIPTS)).toBeNull();
  expect(materialize(now.content, now.rules, rosters(), DEFAULT_RULE_SCRIPTS)).not.toBeNull();
  x.formats[0]!.unresolvedCombinations = [["fixture-mon.2"]];
  expect(() => buildPackage(x, sha256)).toThrow(/INVALID_COMBINATION/);
});

test("rejects missing, ambiguous and wrong-owner bindings and stale revision faces", () => {
  const check = (edit: (x: ReturnType<typeof example>) => void, reason: RegExp) => {
    const x = example();
    edit(x);
    expect(() => buildPackage(x, sha256)).toThrow(reason);
  };
  check((x) => {
    x.formats[0]!.effectiveDefinitions.shift();
  }, /MISSING_BINDING/);
  check(
    (x) =>
      x.formats[0]!.effectiveDefinitions.push({
        gameplayId: "fixture-mon",
        definitionId: "fixture-mon.2",
      }),
    /DUPLICATE_BINDING/,
  );
  check((x) => {
    x.formats[0]!.effectiveDefinitions[0]!.definitionId = "fixture-energy.1";
  }, /DEFINITION_OWNER_MISMATCH/);
  check((x) => {
    x.formats[0]!.effectiveDefinitions[0]!.definitionId = "missing";
  }, /UNKNOWN_DEFINITION/);
  check((x) => x.formats[0]!.playablePrintIds.push("cn:99"), /UNKNOWN_PRINT/);
  check((x) => x.formats[0]!.playablePrintIds.push("cn:2"), /DUPLICATE_PLAYABLE_PRINT/);
  check((x) => {
    x.formats[0]!.playablePrintIds = ["cn:1"];
  }, /UNUSED_BINDING/);
  check((x) => {
    Reflect.deleteProperty(x.revisions[0]!, "face");
  }, /MISSING_REVISION_FACE/);
  check((x) => x.revisions.push(x.revisions[0]!), /DUPLICATE_DEFINITION/);
  check((x) => x.prints.push(x.prints[0]!), /DUPLICATE_PRINT/);
  check((x) => x.formats.push(x.formats[0]!), /DUPLICATE_FORMAT/);
});

test.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true],
])(
  "opening attack=%s supporter=%s are independent; the second player's turn is unaffected",
  (attack, supporter) => {
    const fixture = example();
    const binding = { gameplayId: "fixture-supporter", definitionId: "fixture-supporter.1" };
    const body = {
      ...fixture,
      prints: [...fixture.prints, { printId: "cn:5", gameplayId: binding.gameplayId }],
      revisions: [
        ...fixture.revisions,
        {
          definition: {
            ...binding,
            category: "trainer",
            subtype: "supporter",
            name: "测试支援者",
            requires: "none",
            effect: [],
          },
        },
      ],
      formats: fixture.formats.map((f) => ({
        ...f,
        firstTurn: { attack, supporter },
        playablePrintIds: [...f.playablePrintIds, "cn:5"],
        effectiveDefinitions: [...f.effectiveDefinitions, binding],
      })),
    };
    const pkg = readPackage(buildPackage(body, sha256), sha256),
      p = pkg.profiles[modern]!;
    const cards = ["cn:2", "cn:5", ...Array<string>(58).fill("cn:1")];
    const m = materialize(p.content, p.rules, { A: cards, B: cards }, DEFAULT_RULE_SCRIPTS)!;
    const s = open({
      matchId: "synthetic-first-turn",
      content: m.content,
      rules: m.rules,
      decks: m.rosters,
      random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation()] },
    });
    const actions = (state: typeof s) =>
      legalActions(state, state.current, DEFAULT_RULE_SCRIPTS).map((a) => a.kind);
    expect(actions(s).includes("attack")).toBe(attack);
    expect(actions(s).includes("trainer")).toBe(supporter);
    expect(actions(act(s, { kind: "pass" }))).toEqual(
      expect.arrayContaining(["attack", "trainer"]),
    );
  },
);
