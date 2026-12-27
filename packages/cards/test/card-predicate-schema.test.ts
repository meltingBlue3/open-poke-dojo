import { expect, test } from "vitest";
import type { CardPredicate } from "@open-poke-dojo/engine";
import { cardPredicate } from "../src/index.js";

const basic = { kind: "basic", value: true } as const;
type Cases = { [K in CardPredicate["kind"]]: CardPredicate & { kind: K } };

test("all predicate leaves and combinators round-trip", () => {
  const cases = {
    category: { kind: "category", value: "energy" },
    subtype: { kind: "subtype", value: "pokemon_tool" },
    basic,
    stage: { kind: "stage", value: "stage1" },
    attribute: { kind: "attribute", value: 5 },
    hasRuleBox: { kind: "hasRuleBox", value: false },
    hasDamageCounters: { kind: "hasDamageCounters", value: true },
    hasEnergy: { kind: "hasEnergy", value: true },
    hasTrait: { kind: "hasTrait", value: "GX" },
    excludeTrait: { kind: "excludeTrait", value: "GX" },
    name: { kind: "name", value: "Host" },
    namePrefix: { kind: "namePrefix", value: "Ho" },
    hasAttackName: { kind: "hasAttackName", value: "Hit" },
    all: { kind: "all", predicates: [basic] },
    any: { kind: "any", predicates: [basic] },
    not: { kind: "not", predicate: basic },
  } satisfies Cases;
  for (const item of Object.values(cases)) expect(cardPredicate.parse(item)).toEqual(item);
});
