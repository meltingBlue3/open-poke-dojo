import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const source = new URL("../../../content/source/", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, source), "utf8");

test("every authored shard, reviewed definition and eligibility fact uses its permanent Silver identity", () => {
  const names = readdirSync(new URL("cards/", source)).sort();
  const owners = new Set<string>();
  const definitions: string[] = [];
  for (const name of names) {
    expect(name).toMatch(/^GC-\d{6}\.json$/u);
    const owner = name.slice(0, -5);
    owners.add(owner);
    const shard = JSON.parse(read("cards/" + name));
    for (const p of shard.prints) expect(p.gameplayId).toBe(owner);
    for (const { definition } of shard.revisions) {
      expect(definition.gameplayId).toBe(owner);
      expect(definition.definitionId.split(".")[0]).toBe(owner);
      expect(definition.definitionId).toMatch(/^GC-\d{6}\.v[1-9]\d*$/u);
      if (definition.asPokemon) {
        expect(definition.asPokemon.gameplayId).toBe(owner);
        expect(definition.asPokemon.definitionId).toBe(definition.definitionId);
      }
      definitions.push(definition.definitionId);
    }
  }
  expect(JSON.parse(read("reviewed-definitions.json"))).toEqual(definitions.sort());
  for (const name of readdirSync(new URL("eligibility/facts/", source))) {
    for (const line of read("eligibility/facts/" + name)
      .trim()
      .split("\n")) {
      expect(owners.has(JSON.parse(line).gameplayId)).toBe(true);
    }
  }
});
