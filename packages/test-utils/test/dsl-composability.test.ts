import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { setImmediate, setTimeout } from "node:timers/promises";
import { afterEach, expect, test } from "vitest";
import { effectNode } from "@open-poke-dojo/cards";
import {
  advanceMatch,
  createMatch,
  legalActions,
  fitsCardSelection,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, trainerAction } from "../src/index.js";
import {
  scenarios,
  fixture,
  start,
  checkState,
  drive,
  type Scenario,
} from "./dsl-composability-fixture.js";
import "./dsl-m52b-cases.js";
import "./dsl-m52c1-cases.js";
import "./dsl-m52c2-cases.js";
import "./dsl-m716-cases.js";
import "./dsl-m718-cases.js";
import "./dsl-m720-cases.js";
import "./dsl-m721-cases.js";
import "./dsl-m721-decisions.js";

// Also yield between the imported synchronous matrices so Vitest can acknowledge worker updates.
afterEach(() => setTimeout(0));

const boost: Extract<EffectNode, { kind: "modifier" }> = {
  kind: "modifier",
  side: "self",
  modifier: {
    kind: "damage_out",
    scope: "seat",
    duration: "until_end_of_own_turn",
    value: 40,
    filter: {
      opponentActiveOnly: true,
      defender: {
        kind: "any",
        predicates: [
          { kind: "hasTrait", value: "ex" },
          { kind: "hasTrait", value: "V" },
        ],
      },
    },
  },
};
const combos: EffectNode[] = [
  { kind: "attach_deck_energy", max: 2, anyEnergy: true, sameHost: true },
  {
    kind: "attach_deck_energy",
    max: 2,
    anyEnergy: true,
    distinctTargets: true,
    energyName: "Restricted",
  },
  { kind: "attach_deck_energy", max: 2, specialOnly: true, sameHost: true, hostZone: "bench" },
  {
    kind: "attach_deck_energy",
    max: 2,
    lookTop: 3,
    remainderDestination: "deck_shuffle",
    distinctAttributes: true,
  },
  { kind: "attach_deck_energy", max: 1, revealTop: true, attribute: 4, hostTrait: "future" },
  {
    kind: "attach_deck_energy",
    max: 2,
    anyEnergy: true,
    hostPredicate: { kind: "name", value: "host-a" },
  },
  ...(["hand", "discard"] as const).flatMap((zone) =>
    ([true, false] as const).map((sameHost) => ({
      kind: "attach_effect_energy" as const,
      zone,
      max: 2,
      target: "board" as const,
      attribute: 4 as const,
      sameHost,
    })),
  ),
  {
    kind: "attach_effect_energy",
    zone: "discard",
    max: 2,
    target: "bench",
    anyEnergy: true,
    optional: true,
  },
  {
    kind: "search_deck",
    buckets: ["pokemon", "energy"],
    predicate: { kind: "not", predicate: { kind: "name", value: "other" } },
    reveal: true,
  },
  { kind: "search_deck", max: 2, filter: "bench_basic", upTo: true },
  { kind: "search_deck", max: 1, destination: "deck_top", allowZero: true },
  {
    kind: "look_top",
    count: 3,
    pickCount: 2,
    predicate: { kind: "category", value: "energy" },
    remainderDestination: "deck_shuffle",
  },
  { kind: "look_top", count: 1, discardAndDraw: true },
  ...(["bottom", "lost_zone", "discard"] as const).map((remainderDestination) => ({
    kind: "look_top" as const,
    count: 2,
    pickCount: 1,
    remainderDestination,
  })),
  {
    kind: "recover_discard",
    exact: true,
    buckets: [
      { filter: "pokemon", max: 1 },
      { filter: "basic_energy", max: 2 },
    ],
    destination: "hand",
    excludeSourceName: true,
    excludePaidCards: true,
  },
  { kind: "recover_discard", max: 2, filters: ["pokemon"], destination: "deck" },
  {
    kind: "choose",
    onlyAvailable: true,
    branches: [
      [{ kind: "sequence", nodes: [{ kind: "move_hand", destination: "discard", count: 2 }] }],
      [{ kind: "sequence", nodes: [{ kind: "switch_active", side: "self", target: "active" }] }],
    ],
  },
  {
    kind: "choose",
    onlyAvailable: true,
    branches: [
      [
        {
          kind: "choose",
          onlyAvailable: true,
          branches: [[{ kind: "move_hand", destination: "discard", count: 1 }]],
        },
      ],
      [{ kind: "recover_discard", max: 1, filters: ["pokemon"], destination: "hand" }],
    ],
  },
  { kind: "discard_attached_energy", attribute: 4, target: "board", count: "any" },
  { kind: "discard_attached_energy", attribute: 4, target: "board", count: "all" },
  { kind: "bench_from_discard", max: 2 },
  {
    kind: "bench_from_discard",
    max: 2,
    exact: true,
    onPlaced: [
      { kind: "attach_effect_energy", zone: "discard", max: 2, target: "iteration", attribute: 4 },
    ],
  },
  { kind: "attach_deck_energy", max: 3, anyEnergy: true, sameHost: true },
  boost,
  {
    kind: "modifier",
    side: "opponent",
    modifier: {
      kind: "attack_coin_flip",
      scope: "entity",
      duration: "until_end_of_opponent_next_turn",
      value: 1,
    },
  },
  {
    kind: "modifier",
    side: "self",
    modifier: {
      kind: "damage_in",
      scope: "seat",
      duration: "until_end_of_opponent_next_turn",
      value: -30,
      filter: { opponentAttackOnly: true },
    },
  },
  {
    kind: "modifier",
    side: "self",
    modifier: {
      kind: "prevent_attack_damage",
      scope: "entity",
      duration: "until_end_of_opponent_next_turn",
      value: 1,
      filter: {
        attackerPredicate: {
          kind: "all",
          predicates: [
            { kind: "basic", value: true },
            { kind: "hasEnergy", value: false },
          ],
        },
      },
    },
  },
  {
    kind: "attach_deck_energy",
    max: 2,
    anyEnergy: true,
    sameHost: true,
    hostPredicate: { kind: "not", predicate: { kind: "hasEnergy", value: true } },
  },
  {
    kind: "choose",
    onlyAvailable: true,
    branches: [[{ kind: "switch_active", side: "self", target: "active" }], [boost]],
  },
];
test("defender predicates require an outgoing damage modifier", () => {
  expect(
    effectNode.safeParse({ ...boost, modifier: { ...boost.modifier, kind: "damage_in" } }).success,
  ).toBe(false);
  expect(
    effectNode.safeParse({
      ...boost,
      modifier: { ...boost.modifier, filter: { defender: { kind: "hasTrait", value: "unknown" } } },
    }).success,
  ).toBe(false);
});
test.each(
  combos.map((node, i) => ({
    node,
    label:
      i === 0
        ? "Astra sameHost mixed special energy"
        : i === 19
          ? "exact bucket exclusions"
          : node.kind + " #" + i,
  })),
)(
  "$label: P1-P4 across edge scenarios",
  async ({ node }) => {
    expect(effectNode.safeParse(node).success, JSON.stringify(node)).toBe(true);
    let paths = 0;
    for (const scenario of scenarios) {
      // Yield between deterministic cases so the Vitest worker can acknowledge RPC updates.
      await setImmediate();
      const c = fixture(node, scenario);
      expect(createMatch(c, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
      const s = start(c, scenario);
      const action = trainerAction(s, "cn:7");
      if (
        !legalActions(s, "A", DEFAULT_RULE_SCRIPTS).some(
          (a) => JSON.stringify(a) === JSON.stringify(action),
        )
      )
        continue;
      const input = command(s, "A", action);
      const restored = checkState(s);
      const result = advanceMatch(s, input, DEFAULT_RULE_SCRIPTS);
      expect(result.status, scenario.name).toBe("candidate");
      if (result.status !== "candidate") throw Error(scenario.name);
      expect(advanceMatch(restored, input, DEFAULT_RULE_SCRIPTS)).toEqual(result);
      if (
        node.kind === "attach_deck_energy" &&
        node.sameHost &&
        node.anyEnergy &&
        scenario.name === "heterogeneous"
      ) {
        const p = currentPrompt(result.state);
        const mixed = ["cn:3", "cn:4"].map(
          (print) => p.candidates!.find((c) => c.print === print)!.searchRef,
        );
        expect(mixed.every((ref) => p.options.includes(ref))).toBe(true);
        expect(fitsCardSelection(p, mixed)).toBe(false);
        expect(fitsCardSelection(p, mixed, true)).toBe(false);
      }
      if (
        node.kind === "attach_deck_energy" &&
        node.distinctTargets &&
        scenario.name === "duplicate restricted energy"
      ) {
        const p = currentPrompt(result.state);
        const pair = p.candidates!.filter((c) => c.print === "cn:3").map((c) => c.searchRef);
        expect(pair).toHaveLength(2);
        expect(pair.every((ref) => p.options.includes(ref))).toBe(true);
        expect(fitsCardSelection(p, pair)).toBe(false);
        expect(fitsCardSelection(p, pair, true)).toBe(false);
      }
      paths += drive(result.state);
    }
    expect(paths).toBeGreaterThan(0);
  },
  120000,
);

// Contradictory field combinations are explicitly rejected at the authoring boundary.
test.each([
  ...[{ attackerPredicate: { kind: "hasEnergy", value: true } }, { opponentAttackOnly: true }].map(
    (filter) => ({
      kind: "modifier",
      side: "self",
      modifier: {
        kind: "max_hp",
        scope: "seat",
        duration: "until_end_of_own_turn",
        value: 30,
        filter,
      },
    }),
  ),
  {
    kind: "attach_deck_energy",
    max: 2,
    anyEnergy: true,
    sameHost: true,
    distinctTargets: true,
    energyName: "Restricted",
  },
  { kind: "attach_deck_energy", max: 2, revealTop: true, attribute: 4 },
  {
    kind: "attach_effect_energy",
    zone: "hand",
    max: 2,
    anyEnergy: true,
    target: "board",
    sameHost: true,
  },
  { kind: "search_deck", max: 1, filter: "bench_basic", destination: "deck_top" },
  { kind: "look_top", count: 2, discardAndDraw: true },
  {
    kind: "recover_discard",
    buckets: [{ filter: "pokemon", max: 1 }],
    max: 1,
    destination: "hand",
  },
  { kind: "choose", onlyAvailable: true, branches: [[{ kind: "draw_cards", count: 1 }]] },
  { kind: "bench_from_discard", max: 2, onPlaced: [{ kind: "draw_cards", count: 1 }] },
])("Schema rejects contradictory composition $kind", (node) => {
  expect(effectNode.safeParse(node).success).toBe(false);
});

// A full bench leaves only the staged Item and one other card in hand.
// Its two-card cost must be rejected at declaration, rather than issuing a dead prompt.
test("insufficient declaration cost: one available card cannot pay two", () => {
  const scenario: Scenario = {
    name: "insufficient cost",
    hand: ["cn:1", "cn:2", "cn:6", "cn:6", "cn:6", "cn:11", "cn:7"],
    bench: [1, 2, 3, 4, 5],
    tail: ["cn:3"],
    cost: 2,
  };
  const node: EffectNode = {
    kind: "recover_discard",
    max: 1,
    filters: ["basic_energy"],
    destination: "hand",
    excludePaidCards: true,
  };
  expect(effectNode.safeParse(node).success).toBe(true);
  const state = start(fixture(node, scenario), scenario);
  expect(state.players.A.hand).toHaveLength(2);
  const action = trainerAction(state, "cn:7");
  expect(legalActions(state, "A", DEFAULT_RULE_SCRIPTS)).not.toContainEqual(action);
  checkState(state);
  expect(advanceMatch(state, command(state, "A", action), DEFAULT_RULE_SCRIPTS).status).toBe(
    "rejected",
  );
});

// The same Astra composition must also be safe through the manual Ability entry point.
test("Astra mixed special energy via manual Ability: P1-P4", () => {
  const scenario: Scenario = {
    name: "ability heterogeneous",
    hand: ["cn:1", "cn:2", "cn:7", "cn:3", "cn:4", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:3", "cn:4", "cn:5"],
    ability: true,
  };
  const node: EffectNode = { kind: "attach_deck_energy", max: 2, anyEnergy: true, sameHost: true };
  expect(effectNode.safeParse(node).success).toBe(true);
  const state = start(fixture(node, scenario), scenario);
  const action = { kind: "ability" as const, target: 0, slot: "dsl-matrix-ability" };
  expect(legalActions(state, "A", DEFAULT_RULE_SCRIPTS)).toContainEqual(action);
  const input = command(state, "A", action);
  const restored = checkState(state);
  const result = advanceMatch(state, input, DEFAULT_RULE_SCRIPTS);
  expect(result.status).toBe("candidate");
  if (result.status !== "candidate") throw Error("Ability declaration failed");
  expect(advanceMatch(restored, input, DEFAULT_RULE_SCRIPTS)).toEqual(result);
  const prompt = currentPrompt(result.state);
  const mixed = ["cn:3", "cn:4"].map(
    (print) => prompt.candidates!.find((c) => c.print === print)!.searchRef,
  );
  expect(mixed.every((ref) => prompt.options.includes(ref))).toBe(true);
  expect(fitsCardSelection(prompt, mixed)).toBe(false);
  expect(fitsCardSelection(prompt, mixed, true)).toBe(false);
  expect(drive(result.state)).toBeGreaterThan(0);
});
