import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { findScriptResolutionErrors, type CardDefinition } from "@open-poke-dojo/engine";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { fixedDamageAttack } from "../src/card-templates.js";
import { format, packageM41 as release, profile } from "./m41-fixture.js";

// Independent expectations transcribed from the five read-only WishLab source rows.
// No SQLite path or external source is required by the normal CI suite.
const prints = [
  ["cn:14338", "GC-000041", "波波", "CSV4C", "099/129", 60, 1, 4, 30],
  ["cn:14339", "GC-000043", "比比鸟", "CSV4C", "100/129", 90, 1, 4, 30],
  ["cn:14340", "GC-001457", "大比鸟ex", "CSV4C", "101/129", 280, 0, 4, 30],
  ["cn:9890", "GC-001874", "阿尔宙斯V", "CS5aC", "106/127", 220, 2, 6, 0],
  ["cn:9891", "GC-001338", "阿尔宙斯VSTAR", "CS5aC", "107/127", 280, 2, 6, 0],
] as const;

function mon(gameplay: string): Extract<CardDefinition, { category: "pokemon" }> {
  const def = profile.content.definitions[gameplay];
  if (def?.category !== "pokemon") throw Error("Missing Pokémon " + gameplay);
  return def;
}

test.each(prints)(
  "M4.2: exact print %s retains its reviewed profile memberships",
  (id, gameplay, name, setCode, collectorNumber, hp, retreat, weak, resist) => {
    expect(profile.catalog[id]).toMatchObject({ name, setCode, collectorNumber });
    expect(mon(gameplay)).toMatchObject({
      name,
      hp,
      retreat,
      attribute: 11,
      weakness: { attribute: weak, factor: 2 },
      resistance: resist ? { attribute: 6, amount: resist } : null,
    });
    const memberships = Object.entries(release.profiles)
      .filter(([, other]) => other.content.prints[id])
      .map(([key]) => key)
      .sort();
    expect(memberships).toEqual(
      ["cn:14338", "cn:14339", "cn:14340"].includes(id) ? [format, "standard"] : [format],
    );
  },
);

test.each([
  ["GC-000041", "起风", [11], 20],
  ["GC-000043", "翅膀攻击", [11, 11], 40],
] as const)("M4.2: %s is exactly one M2.3 fixed-damage attack", (gameplay, name, cost, damage) => {
  const { attacks, abilities } = mon(gameplay);
  const id = attacks[0]!.id;
  expect(attacks).toEqual([fixedDamageAttack({ id, name, cost: [...cost], damage })]);
  expect(abilities).toEqual([]);
});

test("M4.2: the two new lines have no external behavior or new builtin dependency", () => {
  expect(findScriptResolutionErrors(profile.content, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  expect(auditContentBundle(profile.content, profile.catalog, [], profile.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  for (const [, gameplay] of prints) {
    const d = mon(gameplay);
    expect(d.abilities.every((a) => !a.script)).toBe(true);
    expect(JSON.stringify(d)).not.toContain('"kind":"behavior"');
  }
});
