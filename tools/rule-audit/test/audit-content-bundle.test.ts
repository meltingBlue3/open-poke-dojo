import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expandDeck, readPackage } from "@open-poke-dojo/cards";
import {
  createMatch,
  lookup,
  type CardScriptSet,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
import { createRulesScriptSet, DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { auditContentBundle } from "../src/index.js";

// Checked-in, immutable Standard data; no locally generated artifacts or external database.
function standard() {
  const file = new URL("../../../content/packages/cn-multi-7.3-d.json", import.meta.url);
  const pkg = readPackage(readFileSync(file), (bytes) =>
    createHash("sha256").update(bytes).digest("hex"),
  );
  const { rules, catalog } = pkg.profiles.standard!;
  const content = structuredClone(pkg.profiles.standard!.content);
  const decks = structuredClone(pkg.presets.filter((d) => d.format === "standard"));
  const audit = (scripts?: CardScriptSet) =>
    auditContentBundle(content, catalog, decks, rules, scripts);
  return { content, decks, rules, audit };
}
const accepted = { ok: true, errors: [], blockedPairs: [] };
const crossing = "dragapult-ex/gardevoir-ex";

// Oracle: the original full-content strict opening, independent of the optimized pair path.
function fullPair(
  f: ReturnType<typeof standard>,
  a: number,
  b: number,
  scripts = DEFAULT_RULE_SCRIPTS,
) {
  const left = f.decks[a]!;
  const right = f.decks[b]!;
  return createMatch(
    {
      content: f.content,
      rules: { ...f.rules, format: "standard", strictCombinationAdmission: true },
      matchId: left.id + "/" + right.id,
      decks: { A: expandDeck(left.cards), B: expandDeck(right.cards) },
      random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
    },
    scripts,
  ).status;
}
function setAbilityScript(content: MatchContentBundle, print: string, id: string) {
  const d = lookup(content, print);
  if (d.category !== "pokemon" || !d.abilities[0]) throw Error("expected a fixture ability");
  const { id: slot, name } = d.abilities[0];
  d.abilities[0] = { id: slot, name, script: id };
  return d.definitionId;
}

test("valid Standard matches all six original full-bundle openings including self-pairs", () => {
  const f = standard();
  expect(f.decks).toHaveLength(3);
  for (let a = 0; a < f.decks.length; ++a)
    for (let b = a; b < f.decks.length; ++b) expect(fullPair(f, a, b)).toBe("candidate");
  expect(f.audit()).toEqual(accepted);
});

test("a well-formed definition with no print remains an identity error outside the paired rosters", () => {
  const f = standard();
  f.decks.splice(1, 1); // The omitted Gardevoir preset is the only one using this identity.
  const orphan = lookup(f.content, "cn:12713").gameplayId;
  for (const print of Object.values(f.content.prints))
    if (print.gameplayId === orphan) delete f.content.prints[print.printId];
  expect(f.audit()).toEqual({ ok: false, errors: ["identity " + orphan], blockedPairs: [] });
});

test("the full-profile pending list blocks the cross-deck combination, without invalidating either self-pair", () => {
  const f = standard();
  f.content.unresolvedCombinations = [
    ["cn:17535", "cn:12713"].map((id) => lookup(f.content, id).definitionId),
  ];
  expect(fullPair(f, 0, 0)).toBe("candidate");
  expect(fullPair(f, 0, 1)).toBe("unresolved_ruling");
  expect(fullPair(f, 1, 1)).toBe("candidate");
  expect(f.audit()).toEqual({ ...accepted, blockedPairs: [crossing] });
});

test("engine-detected opposing scripts are combination errors; a declared pending pair takes precedence", () => {
  const f = standard();
  const left = setAbilityScript(f.content, "cn:17535", "audit-left");
  const right = setAbilityScript(f.content, "cn:12713", "audit-right");
  const scripts = createRulesScriptSet([
    { id: "audit-left", conflictsWith: ["audit-right"] },
    { id: "audit-right" },
  ]);
  expect(fullPair(f, 0, 1, scripts)).toBe("unresolved_ruling");
  expect(f.audit(scripts)).toEqual({
    ok: false,
    errors: ["combination " + crossing],
    blockedPairs: [],
  });
  f.content.unresolvedCombinations = [[left, right]];
  expect(f.audit(scripts)).toEqual({ ...accepted, blockedPairs: [crossing] });
});

test("an off-deck missing script still fails global resolution without blaming reachable pairs", () => {
  const f = standard();
  const id = setAbilityScript(f.content, "cn:12713", "audit-missing");
  f.decks.splice(1, 1);
  expect(fullPair(f, 0, 1)).toBe("candidate");
  expect(f.audit()).toEqual({
    ok: false,
    errors: [`unregistered card behavior: audit-missing (definition ${id})`],
    blockedPairs: [],
  });
});

test("an invalid preset is reported before reducing the content to reachable prints", () => {
  const f = standard();
  f.decks[0]!.cards[0]!.printId = "cn:99999999";
  expect(f.audit()).toEqual({ ok: false, errors: ["deck dragapult-ex"], blockedPairs: [] });
});
