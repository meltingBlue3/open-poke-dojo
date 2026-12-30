import { expect, test } from "vitest";
import { clone, lookup } from "@open-poke-dojo/engine";
import { standardRuleset } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { CARD_CATALOG, standardPlayableContent } from "@open-poke-dojo/test-utils/verification";

test("evolution uses the in-play Basic form even when its printed category is Trainer", () => {
  const content = clone(standardPlayableContent);
  const fossil = lookup(content, "cn:13066");
  const next = lookup(content, "cn:32002");
  const final = lookup(content, "cn:32003");
  if (!fossil.asPokemon || next.category !== "pokemon" || final.category !== "pokemon")
    throw Error("missing evolution fixtures");
  const audit = () => auditContentBundle(content, CARD_CATALOG, [], standardRuleset).errors;
  const error = "evolution " + next.gameplayId;
  next.evolvesFrom = fossil.asPokemon.name;
  delete final.skipFrom;
  expect(audit()).not.toContain(error);
  const basic = fossil.asPokemon;
  delete fossil.asPokemon;
  expect(audit()).toContain(error);
  fossil.asPokemon = { ...basic, basic: false, stage: "stage1" };
  expect(audit()).toContain(error);
  fossil.asPokemon = { ...basic, name: "another form" };
  expect(audit()).toContain(error);
  fossil.asPokemon = basic;
  expect(audit()).not.toContain(error);
  final.evolvesFrom = basic.name;
  expect(audit()).toContain("evolution " + final.gameplayId);
});
