import { expect, test } from "vitest";
import { materialize, standardRuleset } from "../src/index.js";
import type { MatchContentBundle, GameplayCardId, CardDefinitionId } from "@open-poke-dojo/engine";

test("only the two legal rosters enter the match, and unresolved pairs are refused before pruning", () => {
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
  content.unresolvedCombinations = [["d12", "d13"] as CardDefinitionId[]];
  expect(materialize(content, rules, { A, B })).toBeNull();
  expect(materialize(content, rules, { A, B: A.slice(1) })).toBeNull();
  const pair = materialize(content, rules, { A, B: A })!;
  expect(pair.rosters).toEqual({ A, B: A });
  expect(Object.keys(pair.content.prints)).toEqual(["11", "12"]);
  expect(Object.keys(pair.content.definitions)).toEqual(["11", "12"]);
  expect(pair.content.definitions["12"]).toEqual(content.definitions["12"]);
  expect(pair.content.definitions["12"]).not.toBe(content.definitions["12"]);
  expect(pair.rules.strictCombinationAdmission).toBe(true);
});
