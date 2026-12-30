import { readFileSync } from "node:fs";
import { withFixtureCards } from "./authoring-fixture.js";
import { buildPackage, readPackage, sha256 } from "../src/index.js";
import { starter } from "./batch-fixture.js";

const bytes = readFileSync(
  new URL("../../../content/packages/cn-standard-7.2-a.json", import.meta.url),
);
export const batch = readPackage(bytes, sha256);

// No Pokémon, Pokémon Tools, Stadiums or Special Energy ship in Batch A.
// Supply these targets only for tests. No fixture card goes into content/source.
export const basic = "cn:90001",
  large = "cn:90002",
  box = "cn:90003",
  first = "cn:90004",
  second = "cn:90005",
  tool = "cn:90006",
  stadium = "cn:90007",
  special = "cn:90008";
function sample(printId: string, d: object) {
  return {
    printId,
    definition: {
      gameplayId: "fixture-" + printId.slice(3),
      definitionId: "fixture-" + printId.slice(3),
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
const fixture = withFixtureCards(bytes, "batch-a-test", [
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
]);
export const pool = readPackage(buildPackage(fixture, sha256), sha256);
export const { rules } = pool.profiles.standard!;
export const start = starter(pool.profiles.standard!, basic);
