import { expect, test } from "vitest";
import { effectNode } from "@open-poke-dojo/cards";
import { definition } from "../../cards/src/package/definition.js";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import {
  advanceMatch,
  createScriptSet,
  createMatch,
  legalActions,
  type Action,
  type AbilitySlotId,
  type CardDefinition,
  type EffectNode,
  type MatchConfig,
} from "@open-poke-dojo/engine";
import { command, opening } from "../src/index.js";
import { attach, pass, use } from "./scenarios.js";
import {
  catalogFor,
  checkState,
  drive,
  identity,
  mon,
  trainer,
} from "./dsl-composability-fixture.js";
import { seeded } from "./m52c2-fixture.js";

const ability = { kind: "ability", target: 0, slot: "probe" } as const;
const attack = { kind: "attack", attack: "probe-attack" } as const;
type Case = {
  rivalEnergy?: boolean;
  node: EffectNode;
  action: Action;
  available: (edge: boolean) => boolean;
};
const behavior = (id: string): EffectNode => ({ kind: "behavior", id });
const cases: Case[] = [
  ...["active", "board"].map((zone) => ({
    node: behavior("std.transfer-opponent-" + zone),
    action: attack,
    available: () => true,
    rivalEnergy: true,
  })),
  ...(["self", "opponent"] as const).flatMap((side) =>
    [1, 3].map((count) => ({
      node: { kind: "look_top" as const, side, count, reorder: true as const },
      action: ability,
      available: () => true,
    })),
  ),
  {
    node: behavior("rules.search-same-name-as-discard-pokemon"),
    action: ability,
    available: (edge) => !edge,
  },
  {
    node: { kind: "behavior", id: "rules.discard-top-up-to", params: { max: 6 } },
    action: attack,
    available: () => true,
  },
  {
    node: behavior("rules.inspect-hand-paralyze-on-energy"),
    action: attack,
    available: () => true,
  },
  {
    node: behavior("rules.heal-discard-psychic-energy"),
    action: ability,
    available: (edge) => !edge,
  },
  {
    node: behavior("rules.shuffle-self-and-opponent-bench"),
    action: attack,
    available: () => true,
  },
  { node: behavior("rules.inspect-hand-bottom-trainer"), action: ability, available: () => true },
  { node: behavior("rules.swap-opponent-prize-deck-top"), action: ability, available: () => true },
];
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
function probe(node: EffectNode, edge: boolean, rivalEnergy = false) {
  const host = {
    ...mon("probe-host"),
    hp: 250,
    abilities: [
      {
        id: "probe" as AbilitySlotId,
        name: "probe",
        quota: "entity" as const,
        activation: { trigger: "manual" as const, effect: [node] },
      },
    ],
    attacks: [{ id: "probe-attack", name: "probe-attack", cost: [], damage: 0, a5Effect: [node] }],
  } as Pokemon;
  const defs = [
    host,
    mon("probe-bench"),
    { ...identity("energy-psychic"), category: "energy", basic: true, provides: [5] },
    trainer("probe-trainer", [
      { kind: "behavior", id: "mill.deck", params: { side: "self", count: 1 } },
    ]),
    trainer("opponent-trainer", []),
  ].map((d) => definition.parse(d));
  const deck = (head: string[]) => [...head, ...Array<string>(60 - head.length).fill("cn:3")];
  const A = deck(["cn:1", "cn:2", "cn:3", "cn:4", "cn:3", "cn:3", "cn:3"]);
  A[14] = edge ? "cn:3" : "cn:2";
  A[15] = "cn:2";
  const c: MatchConfig = {
    matchId: "m52c2-dsl",
    rules: {
      version: "probe",
      benchSize: 5,
      deckSize: 60,
      prizeCount: 6,
      copyLimit: 4,
      granular: false,
    },
    content: {
      version: "probe",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId, formats: ["probe"] },
        ]),
      ),
    },
    decks: {
      A,
      B: deck(
        edge
          ? ["cn:1", "cn:3", "cn:3", "cn:3", "cn:3", "cn:3", "cn:3"]
          : ["cn:1", "cn:2", "cn:5", "cn:3", "cn:3", "cn:3", "cn:3"],
      ),
    },
    random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
  };
  expect(auditContentBundle(c.content, catalogFor(defs), [], c.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  expect(createMatch(seeded(c), DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
  let s = opening(c, [1], edge ? [] : [1]);
  if (!edge) s = attach(s, "cn:3");
  s = use(s, "cn:4");
  s = pass(s);
  if (rivalEnergy && !edge) s = attach(s, "cn:3");
  return pass(s);
}
test.each(cases)("M5.2c2 DSL $node P1-P4 and denied declarations", (entry) => {
  expect(effectNode.safeParse(entry.node).success).toBe(true);
  for (const edge of [false, true]) {
    const s = probe(entry.node, edge, entry.rivalEnergy);
    const restored = checkState(s);
    const input = command(s, "A", entry.action);
    const legal = legalActions(s, "A", DEFAULT_RULE_SCRIPTS).some(
      (a) => JSON.stringify(a) === JSON.stringify(entry.action),
    );
    expect(legal).toBe(entry.available(edge));
    const result = advanceMatch(s, input, DEFAULT_RULE_SCRIPTS);
    expect(advanceMatch(restored, input, DEFAULT_RULE_SCRIPTS)).toEqual(result);
    if (legal) {
      expect(result.status).toBe("candidate");
      expect(drive(result.state)).toBeGreaterThan(0);
    } else expect(result.status).toBe("rejected");
  }
});
test.each([
  { pickCount: 1 },
  { filter: "pokemon" },
  { predicate: { kind: "category", value: "pokemon" } },
  { remainderDestination: "bottom" },
  { discardAndDraw: true },
  { count: 0 },
  { count: 1.5 },
])("M5.2c2 Schema rejects reorder conflicts %o", (patch) => {
  expect(
    effectNode.safeParse({ kind: "look_top", count: 3, reorder: true, ...patch }).success,
  ).toBe(false);
});
test("M5.2c2 L5 missing behavior rejects even Schema-valid nested composition", () => {
  const node = { kind: "behavior", id: "rules.discard-top-up-to", params: { max: 6 } } as const;
  const s = probe(node, false);
  expect(() => createMatch(s.config, createScriptSet())).toThrow(/unregistered card behavior/);
  expect(createMatch(s.config, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
});
