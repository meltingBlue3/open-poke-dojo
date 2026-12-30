import { expect, test } from "vitest";
import {
  createRulesScriptSet,
  DEFAULT_RULE_SCRIPTS,
  materialize,
  standardRuleset,
} from "../src/index.js";
import {
  createMatch,
  type AbilitySlotId,
  type EffectNode,
  type MatchContentBundle,
  type GameplayCardId,
  type CardDefinitionId,
} from "@open-poke-dojo/engine";

function example() {
  const content: MatchContentBundle = { version: "test-1", prints: {}, definitions: {} };
  for (const id of ["cn:11", "cn:12", "cn:13", "cn:14"]) {
    const gameplayId = id.slice(3) as GameplayCardId;
    const base = {
      gameplayId,
      definitionId: ("d" + id.slice(3)) as CardDefinitionId,
      name: "Print " + id,
    };
    content.prints[id] = { printId: id, gameplayId, formats: ["standard"] };
    content.definitions[gameplayId] =
      id === "cn:11"
        ? { ...base, category: "energy", basic: true, provides: [1] }
        : {
            ...base,
            category: "pokemon",
            basic: true,
            hp: 60,
            retreat: 1,
            attribute: 1,
            weakness: null,
            resistance: null,
            abilities: [],
            attacks: [
              { id: "a", name: "First", cost: [1], damage: 10 },
              { id: "b", name: "Second", cost: [1, 1], damage: 20 },
            ],
          };
  }
  const rules = { ...standardRuleset, format: "standard" as const };
  const A = ["cn:12", ...Array<string>(59).fill("cn:11")],
    B = ["cn:13", ...A.slice(1)];
  return { content, rules, A, B };
}

test("only the two legal rosters enter the match, and unresolved pairs are refused before pruning", () => {
  const { content, rules, A, B } = example();
  content.unresolvedCombinations = [["d12", "d13"] as CardDefinitionId[]];
  expect(materialize(content, rules, { A, B }, DEFAULT_RULE_SCRIPTS)).toBeNull();
  expect(materialize(content, rules, { A: B, B: A }, DEFAULT_RULE_SCRIPTS)).toBeNull();
  expect(materialize(content, rules, { A, B: A.slice(1) }, DEFAULT_RULE_SCRIPTS)).toBeNull();
  // Both definitions in one deck are also subject to the same explicit block.
  expect(
    materialize(content, rules, { A: ["cn:13", ...A.slice(0, 59)], B: A }, DEFAULT_RULE_SCRIPTS),
  ).toBeNull();
  const pair = materialize(content, rules, { A, B: A }, DEFAULT_RULE_SCRIPTS)!;
  expect(pair.rosters).toEqual({ A, B: A });
  expect(Object.keys(pair.content.prints).sort()).toEqual(["cn:11", "cn:12"]);
  expect(Object.keys(pair.content.definitions)).toEqual(["11", "12"]);
  expect(pair.content.definitions["12"]).toEqual(content.definitions["12"]);
  expect(pair.content.definitions["12"]).not.toBe(content.definitions["12"]);
  expect(pair.rules.strictCombinationAdmission).toBe(true);
});

test("alternate prints share copy limits and one definition, while roster order and roles survive", () => {
  const { content, rules, A, B } = example();
  content.prints["cn:15"] = { ...content.prints["cn:12"]!, printId: "cn:15" };
  const mon = content.definitions["12"]!;
  mon.asAttachment = "pokemon_tool";
  mon.grant = { id: "grant" as AbilitySlotId, name: "Grant", script: "heal" };
  const prints = ["cn:12", "cn:15", "cn:15", "cn:12", ...A.slice(4)];
  const result = materialize(content, rules, { A: prints, B }, DEFAULT_RULE_SCRIPTS)!;
  expect(result.rosters.A).toEqual(prints);
  expect(Object.keys(result.content.prints).sort()).toEqual(["cn:11", "cn:12", "cn:13", "cn:15"]);
  expect(Object.keys(result.content.definitions)).toEqual(["11", "12", "13"]);
  expect(result.content.definitions["12"]).toEqual(mon);
  prints[4] = "cn:15";
  expect(materialize(content, rules, { A: prints, B }, DEFAULT_RULE_SCRIPTS)).toBeNull();
  expect(result.rosters.A[4]).toBe("cn:11");
  for (const ruleTag of ["prism_star", "ace_spec", "radiant"] as const) {
    mon.ruleTags = [ruleTag];
    expect(
      materialize(content, rules, { A: ["cn:15", ...A.slice(0, 59)], B }, DEFAULT_RULE_SCRIPTS),
    ).toBeNull();
    expect(materialize(content, rules, { A, B }, DEFAULT_RULE_SCRIPTS)).not.toBeNull();
  }
  content.prints["cn:15"]!.formats = ["expanded"];
  for (const head of ["cn:11", "cn:15", "cn:999"]) {
    expect(
      materialize(content, rules, { A: [head, ...A.slice(1)], B }, DEFAULT_RULE_SCRIPTS),
    ).toBeNull();
  }
});

test("strict engine suppression conflict is still checked on the reduced match", () => {
  const { content, rules, A, B } = example();
  const mon = content.definitions["12"]!,
    rival = content.definitions["13"]!;
  if (mon.category !== "pokemon" || rival.category !== "pokemon") throw Error("fixture");
  mon.abilities = [{ id: "s" as AbilitySlotId, name: "Suppress", script: "suppress_active" }];
  rival.abilities = [{ id: "g" as AbilitySlotId, name: "Gas", script: "gas" }];
  const open = (rivalDeck: string[]) => {
    const m = materialize(content, rules, { A, B: rivalDeck }, DEFAULT_RULE_SCRIPTS)!;
    return createMatch(
      {
        matchId: "suppression",
        rules: m.rules,
        decks: m.rosters,
        content: m.content,
        random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
      },
      DEFAULT_RULE_SCRIPTS,
    ).status;
  };
  expect(open(B)).toBe("unresolved_ruling");
  expect(open(A)).toBe("candidate");
});
test.each(["ability", "nested", "executor", "rule"] as const)(
  "rejects unresolved %s in either roster before materializing",
  (mode) => {
    const { content, rules, A, B } = example();
    const rival = content.definitions["13"]!;
    if (rival.category !== "pokemon") throw Error("fixture");
    if (mode === "ability")
      rival.abilities.push({ id: "custom" as AbilitySlotId, name: "Custom", script: "plugin" });
    else if (mode === "rule")
      Reflect.set(rival.abilities, 0, { id: "rule", name: "Rule", rule: "unknown-rule" });
    else {
      const nodes: EffectNode[] = [
        { kind: "behavior", id: mode === "executor" ? "no-executor" : "nested" },
      ];
      rival.attacks[0]!.a5Effect = [
        {
          kind: "conditional",
          condition: "has_deck",
          then: [{ kind: "sequence", repeat: 1, nodes }],
        },
      ];
    }
    const set = createRulesScriptSet([{ id: "no-executor" }]);
    expect(DEFAULT_RULE_SCRIPTS.has("embrace")).toBe(true);
    expect(materialize(content, rules, { A, B }, set)).toBeNull();
    expect(materialize(content, rules, { A: B, B: A }, set)).toBeNull();
    expect(materialize(content, rules, { A, B: A }, set)).not.toBeNull();
    if (mode === "ability")
      expect(
        materialize(content, rules, { A, B }, createRulesScriptSet([{ id: "plugin" }])),
      ).not.toBeNull();
  },
);
