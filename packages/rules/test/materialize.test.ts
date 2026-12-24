import { expect, test } from "vitest";
import {
  createRulesBehaviorSet,
  DEFAULT_RULES_BEHAVIORS,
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
  for (const id of [11, 12, 13, 14]) {
    const gameplayId = String(id) as GameplayCardId;
    const base = { gameplayId, definitionId: ("d" + id) as CardDefinitionId, name: "Print " + id };
    content.prints[id] = { printId: id, gameplayId, formats: ["standard"] };
    content.definitions[gameplayId] =
      id === 11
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
  const A = [12, ...Array<number>(59).fill(11)],
    B = [13, ...A.slice(1)];
  return { content, rules, A, B };
}

test("only the two legal rosters enter the match, and unresolved pairs are refused before pruning", () => {
  const { content, rules, A, B } = example();
  content.unresolvedCombinations = [["d12", "d13"] as CardDefinitionId[]];
  expect(materialize(content, rules, { A, B })).toBeNull();
  expect(materialize(content, rules, { A: B, B: A })).toBeNull();
  expect(materialize(content, rules, { A, B: A.slice(1) })).toBeNull();
  // Both definitions in one deck are also subject to the same explicit block.
  expect(materialize(content, rules, { A: [13, ...A.slice(0, 59)], B: A })).toBeNull();
  const pair = materialize(content, rules, { A, B: A })!;
  expect(pair.rosters).toEqual({ A, B: A });
  expect(Object.keys(pair.content.prints)).toEqual(["11", "12"]);
  expect(Object.keys(pair.content.definitions)).toEqual(["11", "12"]);
  expect(pair.content.definitions["12"]).toEqual(content.definitions["12"]);
  expect(pair.content.definitions["12"]).not.toBe(content.definitions["12"]);
  expect(pair.rules.strictCombinationAdmission).toBe(true);
});

test("alternate prints share copy limits and one definition, while roster order and roles survive", () => {
  const { content, rules, A, B } = example();
  content.prints[15] = { ...content.prints[12]!, printId: 15 };
  const mon = content.definitions["12"]!;
  mon.asAttachment = "pokemon_tool";
  mon.grant = { id: "grant" as AbilitySlotId, name: "Grant", mechanic: "heal" };
  const prints = [12, 15, 15, 12, ...A.slice(4)];
  const result = materialize(content, rules, { A: prints, B })!;
  expect(result.rosters.A).toEqual(prints);
  expect(Object.keys(result.content.prints)).toEqual(["11", "12", "13", "15"]);
  expect(Object.keys(result.content.definitions)).toEqual(["11", "12", "13"]);
  expect(result.content.definitions["12"]).toEqual(mon);
  prints[4] = 15;
  expect(materialize(content, rules, { A: prints, B })).toBeNull();
  expect(result.rosters.A[4]).toBe(11);
  for (const ruleTag of ["prism_star", "ace_spec", "radiant"] as const) {
    mon.ruleTags = [ruleTag];
    expect(materialize(content, rules, { A: [15, ...A.slice(0, 59)], B })).toBeNull();
    expect(materialize(content, rules, { A, B })).not.toBeNull();
  }
  content.prints[15]!.formats = ["expanded"];
  for (const head of [11, 15, 999]) {
    expect(materialize(content, rules, { A: [head, ...A.slice(1)], B })).toBeNull();
  }
});

test("strict engine suppression conflict is still checked on the reduced match", () => {
  const { content, rules, A, B } = example();
  const mon = content.definitions["12"]!,
    rival = content.definitions["13"]!;
  if (mon.category !== "pokemon" || rival.category !== "pokemon") throw Error("fixture");
  mon.abilities = [{ id: "s" as AbilitySlotId, name: "Suppress", mechanic: "suppress_active" }];
  rival.abilities = [{ id: "g" as AbilitySlotId, name: "Gas", rule: "gas" }];
  const open = (rivalDeck: number[]) => {
    const m = materialize(content, rules, { A, B: rivalDeck })!;
    return createMatch({
      matchId: "suppression",
      rules: m.rules,
      decks: m.rosters,
      content: m.content,
      random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
    }).status;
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
      rival.abilities.push({ id: "custom" as AbilitySlotId, name: "Custom", behavior: "plugin" });
    else if (mode === "rule")
      Reflect.set(rival.abilities, 0, { id: "rule", name: "Rule", rule: "unknown-rule" });
    else {
      const nodes: EffectNode[] = [
        { kind: "behavior", id: mode === "executor" ? "no-executor" : "nested" },
      ];
      rival.attacks[0]!.a5Effect = [
        { kind: "conditional", condition: "has_deck", then: [{ kind: "repeat", count: 1, nodes }] },
      ];
    }
    const set = createRulesBehaviorSet([{ id: "no-executor" }]);
    expect(DEFAULT_RULES_BEHAVIORS.has("embrace")).toBe(true);
    expect(materialize(content, rules, { A, B }, set)).toBeNull();
    expect(materialize(content, rules, { A: B, B: A }, set)).toBeNull();
    expect(materialize(content, rules, { A, B: A }, set)).not.toBeNull();
    if (mode === "ability")
      expect(
        materialize(content, rules, { A, B }, createRulesBehaviorSet([{ id: "plugin" }])),
      ).not.toBeNull();
  },
);
