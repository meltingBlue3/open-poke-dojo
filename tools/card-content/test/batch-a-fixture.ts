import { readFileSync } from "node:fs";
import { packageRules } from "@open-poke-dojo/cards";
import { materialize } from "@open-poke-dojo/rules";
import { buildPackage, readPackage, sha256 } from "../src/index.js";
import { open, permutation } from "./match.js";

const bytes = readFileSync(
  new URL("../../../content/packages/cn-standard-7.2-a.json", import.meta.url),
);
export const batch = readPackage(bytes, sha256);
const { cards } = JSON.parse(bytes.toString("utf8")) as { cards: unknown[] };

// No Pokémon, Pokémon Tools, Stadiums or Special Energy ship in Batch A.
// Supply these targets only for tests. No fixture card goes into content/source.
export const basic = 90001,
  large = 90002,
  box = 90003,
  first = 90004,
  second = 90005,
  tool = 90006,
  stadium = 90007,
  special = 90008;
function sample(printId: number, d: object) {
  return {
    prints: [{ printId }],
    definition: {
      gameplayId: "fixture-" + printId,
      definitionId: "fixture-" + printId,
      name: "测试" + printId,
      ...d,
    },
  };
}
const mon = {
  category: "pokemon",
  basic: true,
  stage: "basic",
  hp: 70,
  attribute: 11,
  retreat: 1,
  weakness: null,
  resistance: null,
  abilities: [],
  attacks: [{ id: "hit", name: "测试招式", damage: 100, cost: [] }],
};
const trainer = { category: "trainer", requires: "none", effect: [] };
export const fixture = {
  version: "batch-a-test",
  format: "standard",
  unresolvedCombinations: [],
  cards: [
    ...cards,
    sample(basic, mon),
    sample(large, { ...mon, hp: 80 }),
    sample(box, { ...mon, ruleTags: ["ex"], prizes: 2 }),
    sample(first, { ...mon, basic: false, stage: "stage1", evolvesFrom: "测试" + basic }),
    sample(second, {
      ...mon,
      basic: false,
      stage: "stage2",
      evolvesFrom: "测试" + first,
      skipFrom: "测试" + basic,
    }),
    sample(tool, { ...trainer, subtype: "pokemon_tool" }),
    sample(stadium, { ...trainer, subtype: "stadium" }),
    sample(special, { category: "energy", basic: false, provides: [11] }),
  ],
  presets: [],
};
export const pool = readPackage(buildPackage(fixture, sha256), sha256);
export const rules = { ...packageRules, format: pool.format };
export const deck = (opening: number[], tail: number[] = []) => [
  ...opening,
  ...Array<number>(60 - opening.length - tail.length).fill(16129),
  ...tail,
];

export function start(
  A: number[],
  {
    B = [basic],
    tail = [],
    benchA = [],
    benchB = [],
    tape = [],
  }: {
    B?: number[];
    tail?: number[];
    benchA?: number[];
    benchB?: number[];
    tape?: (boolean | number[])[];
  } = {},
) {
  const frozen = materialize(pool.content, rules, { A: deck(A, tail), B: deck(B) });
  if (!frozen) throw Error("Illegal fixture deck");
  return open(
    {
      matchId: "batch-a",
      content: frozen.content,
      rules: frozen.rules,
      decks: frozen.rosters,
      random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation(), ...tape] },
    },
    { A: benchA, B: benchB },
  );
}
