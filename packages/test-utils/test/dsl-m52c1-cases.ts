import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { effectNode } from "@open-poke-dojo/cards";
import { definition as cardDefinition } from "../../cards/src/package/definition.js";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import {
  createMatch,
  legalActions,
  queryEffectiveMaxHP,
  type EffectNode,
  type CardDefinition,
  type AbilitySlotId,
  type MatchConfig,
  type MatchState,
} from "@open-poke-dojo/engine";
import { opening, permutation } from "../src/index.js";
import { act, attach, pass, ref } from "./scenarios.js";
import {
  catalogFor,
  checkState,
  drive,
  identity,
  mon,
  trainer,
} from "./dsl-composability-fixture.js";

type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
const creature = (id: string, patch: Partial<Pokemon> = {}): Pokemon => ({
  ...(mon(id) as Pokemon),
  hp: 300,
  attacks: [{ id: "move", name: "move", cost: [], damage: 30 }],
  ...patch,
});
const optional = (node: EffectNode): EffectNode => ({ kind: "optional", nodes: [node] });
const skill = (effect: EffectNode[]) => ({
  id: "probe" as AbilitySlotId,
  name: "probe",
  quota: "entity" as const,
  activation: { trigger: "manual" as const, effect },
});
function probe(
  node: EffectNode,
  variation: {
    foeEnergy?: boolean;
    foeBench?: boolean;
    ownBench?: boolean;
    scarce?: boolean;
    source?: boolean;
  },
) {
  const user = creature("user", {
    abilities: [skill([node])],
    ...(variation.source
      ? { attacks: [{ id: "move", name: "move", cost: [], damage: 0, a5Effect: [node] }] }
      : {}),
  });
  const defs = [
    user,
    creature("reserve", { ruleTags: ["future"] }),
    creature("user-next", {
      basic: false,
      stage: "stage1",
      evolvesFrom: "user",
      ruleTags: ["future"],
    }),
    creature("reserve-next", {
      basic: false,
      stage: "stage1",
      evolvesFrom: "reserve",
      ruleTags: ["future"],
    }),
    { ...identity("energy"), category: "energy", basic: true, provides: [4] },
    {
      ...identity("special"),
      category: "energy",
      basic: false,
      energyProfile: {
        units: [[4]],
        onHandAttach: { hostAttribute: 4, effect: [{ kind: "draw_cards", count: 2 }] },
        onActiveAttackDamageAttribute: 4,
      },
      onActiveAttackDamage: [{ kind: "place_counter", count: 2 }],
    },
    creature("rival", {
      abilities: [
        {
          id: "skin" as AbilitySlotId,
          name: "skin",
          staticModifiers: [{ kind: "max_hp", scope: "self", delta: 20, perAttachedEnergy: 4 }],
        },
      ],
    }),
    trainer("suppression", [], "suppress_energy"),
    trainer("probe-item", [node]),
  ].map((d) => cardDefinition.parse(d));
  const deck = (head: string[]) => [...head, ...Array<string>(60 - head.length).fill("cn:5")];
  const A = deck(["cn:1", "cn:2", "cn:5", "cn:6", "cn:8", "cn:9", "cn:5"]);
  A[17] = "cn:3";
  if (!variation.scarce) A[18] = "cn:4";
  const cfg: MatchConfig = {
    matchId: "m52c1-dsl",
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
    decks: { A, B: deck(["cn:7", "cn:2", "cn:5", "cn:6", "cn:5", "cn:5", "cn:5"]) },
    random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation()] },
  };
  const catalog = catalogFor(defs);
  catalog["cn:3"]!.stage = "stage1";
  catalog["cn:4"]!.stage = "stage1";
  expect(auditContentBundle(cfg.content, catalog, [], cfg.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  expect(createMatch(cfg, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
  let s = opening(cfg, variation.ownBench ? [1] : [], variation.foeBench ? [1] : []);
  if (variation.ownBench) s = attach(s, "cn:5", 1);
  s = pass(s);
  if (variation.foeEnergy) s = attach(s, "cn:6");
  return pass(s);
}
function exercise(s: MatchState, action: Parameters<typeof act>[1]) {
  checkState(s);
  if (
    !legalActions(s, s.current, DEFAULT_RULE_SCRIPTS).some(
      (a) => JSON.stringify(a) === JSON.stringify(action),
    )
  )
    return 0;
  return drive(act(s, action));
}
const ability = { kind: "ability", target: 0, slot: "probe" } as const;

test.each(["discard", "deck_top"] as const)(
  "M5.2c1 optional energy destination %s P1-P4",
  (destination) => {
    const node = optional({
      kind: "discard_attached_energy",
      target: "opponent_active",
      count: 1,
      destination,
    });
    expect(effectNode.safeParse(node).success).toBe(true);
    for (const foeEnergy of [false, true]) {
      const s = probe(node, { foeEnergy });
      expect(exercise(s, ability)).toBeGreaterThan(0);
    }
  },
);
test.each(["future", "ancient"] as const)("M5.2c1 switch target predicate %s P1-P4", (value) => {
  const node: EffectNode = {
    kind: "switch_active",
    side: "opponent",
    target: "bench",
    benchPredicate: { kind: "name", value: value === "future" ? "reserve" : "absent" },
  };
  expect(effectNode.safeParse(node).success).toBe(true);
  for (const foeBench of [false, true]) {
    const s = probe(node, { foeBench });
    expect(exercise(s, ability) > 0).toBe(foeBench && value === "future");
  }
});
test.each([true, false])(
  "M5.2c1 return with attachments=%s and source exclusion P1-P4",
  (keepAttachments) => {
    const node = optional({ kind: "return_pokemon", excludeSourceName: true, keepAttachments });
    expect(effectNode.safeParse(node).success).toBe(true);
    for (const ownBench of [false, true])
      expect(exercise(probe(node, { ownBench }), ability)).toBeGreaterThan(0);
  },
);
test.each([1, 2])("M5.2c1 board evolution max=%i and scarce deck P1-P4", (max) => {
  const node: EffectNode = { kind: "evolve_from_deck", target: "board", max, trait: "future" };
  expect(effectNode.safeParse(node).success).toBe(true);
  for (const scarce of [false, true])
    expect(exercise(probe(node, { ownBench: true, scarce }), ability)).toBeGreaterThan(0);
});
test.each([true, false])("M5.2c1 source evolution timing override=%s P1-P4", (ignoreTiming) => {
  const node: EffectNode = {
    kind: "evolve_from_deck",
    target: "source",
    ignoreTiming,
    trait: "future",
  };
  expect(effectNode.safeParse(node).success).toBe(true);
  const s = probe(node, { source: true });
  expect(exercise(s, { kind: "attack", attack: "move" })).toBeGreaterThan(0);
});
test("M5.2c1 timed counter retaliation P1-P4", () => {
  const node: EffectNode = {
    kind: "modifier",
    side: "self",
    modifier: {
      kind: "retaliate_counters",
      scope: "entity",
      value: 12,
      duration: "until_end_of_opponent_next_turn",
    },
  };
  expect(effectNode.safeParse(node).success).toBe(true);
  let s = probe(node, { source: true });
  s = checkState(act(s, { kind: "attack", attack: "move" }));
  s = checkState(act(s, { kind: "attack", attack: "move" }));
  expect(s.players.B.active!.damageCounters).toBe(12);
  expect(drive(s)).toBeGreaterThan(0);
});
test("M5.2c1 energy on-hand damage/HP composition P1-P4", () => {
  const node: EffectNode = { kind: "draw_cards", count: 1 };
  for (const suppressed of [false, true]) {
    let s = probe(node, {});
    if (suppressed) s = checkState(act(s, { kind: "stadium", card: ref(s, "cn:8") }));
    // Resolve a genuine hand attachment with matching type, then a rival attack.
    const deck = s.players.A.deck.length;
    s = checkState(attach(s, "cn:6"));
    expect(s.players.A.deck.length).toBe(deck - (suppressed ? 0 : 2));
    s = checkState(pass(s));
    const hp = queryEffectiveMaxHP(s, s.players.B.active!);
    s = checkState(attach(s, "cn:5"));
    expect(queryEffectiveMaxHP(s, s.players.B.active!)).toBe(hp + 20);
    s = checkState(act(s, { kind: "attack", attack: "move" }));
    expect(s.players.B.active!.damageCounters).toBe(suppressed ? 0 : 2);
    expect(drive(s)).toBeGreaterThan(0);
  }
});
test.each([
  { kind: "evolve_from_deck", target: "source", max: 2 },
  { kind: "evolve_from_deck", max: 0 },
  { kind: "evolve_from_deck", max: 1.5 },
  { kind: "discard_attached_energy", target: "opponent_active", destination: "hand" },
  {
    kind: "switch_active",
    side: "opponent",
    target: "bench",
    benchPredicate: { kind: "unknown" },
  },
  { kind: "return_pokemon", keepAttachments: "yes" },
])("M5.2c1 Schema rejects invalid narrow generalization $kind", (node) => {
  expect(effectNode.safeParse(node).success).toBe(false);
});
