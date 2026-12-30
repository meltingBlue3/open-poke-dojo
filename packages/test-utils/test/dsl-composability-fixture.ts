import { rulesPosition, DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect } from "vitest";
import { cardAttribute, type CardCatalogEntry } from "@open-poke-dojo/cards";
import { definition as cardDefinition } from "../../cards/src/package/definition.js";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import {
  createMatch,
  coin,
  shuffle,
  splitMixSeed,
  queryEffectiveAbilities,
  scriptId,
  queryEffectiveMaxHP,
  type AbilitySlotId,
  type MatchConfig,
  type EffectNode,
  type CardDefinition,
  type GameplayCardId,
  type CardDefinitionId,
} from "@open-poke-dojo/engine";
import { currentPrompt, step } from "../src/index.js";
import { attach, stadium, tool } from "./scenarios.js";

export const identity = (id: string, name = id) => ({
  name,
  gameplayId: id as GameplayCardId,
  definitionId: id as CardDefinitionId,
});
export const mon = (id: string, ruleTags: ("ancient" | "future")[] = []): CardDefinition => ({
  ...identity(id),
  ruleTags,
  category: "pokemon",
  basic: true,
  hp: 100,
  attribute: 4,
  weakness: null,
  resistance: null,
  retreat: 0,
  attacks: [],
  abilities: [],
});
export const energy = (id: string, trait?: "ancient" | "future", name = id): CardDefinition =>
  trait
    ? {
        ...identity(id, name),
        category: "energy",
        basic: false,
        energyProfile: { units: [[4]], hostTrait: trait },
      }
    : { ...identity(id, name), category: "energy", basic: true, provides: [4] };
export const trainer = (
  id: string,
  nodes: EffectNode[],
  rule?: "suppress_energy" | "suppress_tools",
): CardDefinition => ({
  ...identity(id),
  category: "trainer",
  subtype: rule ? "stadium" : "item",
  requires: "none",
  effect: nodes,
  ...(rule ? { stadiumRule: rule } : {}),
});
const cards = (nodes: EffectNode[]) => [
  mon("host-a", ["ancient"]),
  mon("host-b", ["future"]),
  energy("special-a", "ancient", "Restricted"),
  energy("special-b", "future", "Restricted"),
  energy("basic"),
  mon("other"),
  trainer("probe", nodes),
  trainer("energy-lock", [], "suppress_energy"),
  trainer("tool-lock", [], "suppress_tools"),
  trainer("filler", []),
  mon("both", ["ancient", "future"]),
];
export type Scenario = {
  name: string;
  hand: string[];
  bench: number[];
  tail: string[];
  discard?: number;
  attach?: string;
  stadium?: string;
  clearHand?: boolean;
  paid?: boolean;
  cost?: number;
  ability?: boolean;
  suppressed?: boolean;
};
export const scenarios: Scenario[] = [
  {
    name: "empty hand, full bench",
    hand: ["cn:1", "cn:2", "cn:6", "cn:6", "cn:6", "cn:11", "cn:7"],
    bench: [1, 2, 3, 4, 5],
    tail: ["cn:3"],
    clearHand: true,
  },
  {
    name: "revival and scarce energy",
    hand: ["cn:1", "cn:2", "cn:7", "cn:3", "cn:4", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:1", "cn:2", "cn:5"],
    discard: 3,
  },
  {
    name: "paid card excluded",
    hand: ["cn:1", "cn:2", "cn:6", "cn:6", "cn:6", "cn:11", "cn:7"],
    bench: [1, 2, 3, 4, 5],
    tail: ["cn:6", "cn:5"],
    discard: 2,
    paid: true,
  },
  {
    name: "heterogeneous",
    hand: ["cn:1", "cn:2", "cn:7", "cn:3", "cn:4", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:3", "cn:4", "cn:5"],
  },
  {
    name: "duplicate restricted energy",
    hand: ["cn:1", "cn:2", "cn:7", "cn:3", "cn:5", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:3", "cn:3", "cn:4"],
  },
  {
    name: "common host",
    hand: ["cn:1", "cn:11", "cn:7", "cn:3", "cn:4", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:3", "cn:4", "cn:5"],
  },
  {
    name: "no matching host, empty bench",
    hand: ["cn:6", "cn:7", "cn:5", "cn:3", "cn:4", "cn:10", "cn:5"],
    bench: [],
    tail: ["cn:3", "cn:4"],
  },
  {
    name: "full bench, single card",
    hand: ["cn:1", "cn:2", "cn:6", "cn:6", "cn:6", "cn:11", "cn:7"],
    bench: [1, 2, 3, 4, 5],
    tail: ["cn:3"],
  },
  {
    name: "empty deck, empty bench",
    hand: ["cn:1", "cn:7", "cn:5", "cn:5", "cn:5", "cn:5", "cn:5"],
    bench: [],
    tail: [],
  },
  {
    name: "discard pool",
    hand: ["cn:1", "cn:2", "cn:7", "cn:3", "cn:4", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:3", "cn:4", "cn:6"],
    discard: 2,
  },
  {
    name: "special energy suppressed",
    hand: ["cn:1", "cn:2", "cn:7", "cn:3", "cn:8", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:3", "cn:4", "cn:6"],
    attach: "cn:3",
    stadium: "cn:8",
  },
  {
    name: "tool and ability suppression",
    hand: ["cn:1", "cn:2", "cn:7", "cn:5", "cn:9", "cn:5", "cn:10"],
    bench: [1],
    tail: ["cn:3", "cn:4", "cn:6"],
    attach: "cn:5",
    stadium: "cn:9",
    suppressed: true,
  },
];
export function catalogFor(defs: CardDefinition[]): Record<string, CardCatalogEntry> {
  return Object.fromEntries(
    defs.map((d, i) => [
      "cn:" + (i + 1),
      {
        printId: "cn:" + (i + 1),
        gameplayId: d.gameplayId,
        name: d.name,
        category: d.category,
        ...(d.category === "pokemon" ? { hp: d.hp, retreat: d.retreat, stage: "basic" } : {}),
        ...(d.category === "trainer" ? { subtype: d.subtype, trainerText: "Synthetic" } : {}),
        ...(cardAttribute(d) === undefined ? {} : { attribute: cardAttribute(d)! }),
        formats: ["probe"],
        ruleTags: d.ruleTags ?? [],
        setCode: "probe",
        collectorNumber: String(i + 1),
        attacksSummary:
          d.category === "pokemon" ? d.attacks.map((a) => ({ ...a, text: "Synthetic" })) : [],
        abilitiesSummary:
          d.category === "pokemon"
            ? d.abilities.map((a) => ({ id: a.id, name: a.name, text: "Synthetic" }))
            : [],
        accentHex: "#123456",
      },
    ]),
  );
}
// Invert the engine's deterministic opening shuffle, leaving all later randomness real.
function orderedDeck(desired: string[], permutation: number[]) {
  const result = desired.slice();
  permutation.forEach((source, i) => {
    result[source] = desired[i]!;
  });
  return result;
}
export function fixture(node: EffectNode, scenario: Scenario): MatchConfig {
  const prep: EffectNode[] = [
    ...(scenario.paid || scenario.cost
      ? [{ kind: "pay_discard_cost" as const, count: scenario.cost ?? 1 }]
      : []),
    {
      kind: "behavior",
      id: "mill.deck",
      params: { side: "self", count: 46 - scenario.tail.length + (scenario.discard ?? 0) },
    },
    ...(scenario.clearHand
      ? [{ kind: "move_hand" as const, destination: "discard" as const, count: "all" as const }]
      : []),
  ];
  const core = cards(scenario.ability ? [] : [...prep, node]);
  if (scenario.ability) {
    const host = core[0]!;
    if (host.category !== "pokemon") throw Error("invalid fixture");
    host.abilities = [
      {
        id: "dsl-matrix-ability" as AbilitySlotId,
        name: "Allocation",
        quota: "entity",
        activation: { trigger: "manual", effect: [...prep, node] },
      },
    ];
  }
  if (scenario.suppressed) {
    const host = core[0]!,
      rival = core[5]!,
      attached = core[9]!;
    if (
      host.category !== "pokemon" ||
      rival.category !== "pokemon" ||
      attached.category !== "trainer"
    )
      throw Error("invalid fixture");
    host.abilities = [
      {
        id: "retreat-aura" as AbilitySlotId,
        name: "Retreat Aura",
        staticModifiers: [
          { kind: "retreat_free", scope: "own_board", target: { kind: "basic", value: true } },
        ],
      },
    ];
    rival.abilities = [
      { id: "suppressing-aura" as AbilitySlotId, name: "Suppressing Aura", script: "gas" },
    ];
    attached.subtype = "pokemon_tool";
    attached.hpBonus = 40;
  }
  const defs = [
    ...core,
    ...Array.from({ length: 12 }, (_, i) => trainer("deck-filler-" + i, [])),
  ].map((d) => cardDefinition.parse(d));
  const a = [
    ...scenario.hand,
    ...Array<string>(6).fill("cn:5"),
    "cn:5",
    ...Array.from(
      { length: 46 - scenario.tail.length },
      (_, i) => "cn:" + (12 + Math.floor(i / 4)),
    ),
    ...scenario.tail,
  ];
  const b = ["cn:6", ...Array<string>(a.length - 1).fill("cn:5")];
  const random = { version: "xoshiro128ss-v1" as const, seed: splitMixSeed(23) };
  const start = coin(random, "opening");
  const left = shuffle(random, "A", a.length, start.next);
  const right = shuffle(random, "B", b.length, left.next);
  const deckA = orderedDeck(a, left.record.result as number[]);
  const deckB = orderedDeck(b, right.record.result as number[]);
  const c: MatchConfig = {
    matchId: "dsl-property",
    rules: {
      version: "probe",
      benchSize: 5,
      deckSize: 60,
      prizeCount: 6,
      copyLimit: 4,
      granular: true,
    },
    content: {
      version: "dsl-property",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId, formats: ["probe"] },
        ]),
      ),
    },
    decks: { A: deckA, B: deckB },
    random,
  };
  expect(auditContentBundle(c.content, catalogFor(defs), [], c.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  return c;
}
export function start(c: MatchConfig, scenario: Scenario) {
  let s = createMatch(c, DEFAULT_RULE_SCRIPTS).state;
  const chooser = currentPrompt(s).seat;
  s = step(s, chooser, { kind: "order", choice: chooser === "A" ? "first" : "second" });
  for (const seat of ["A", "B"] as const) {
    const p = s.players[seat];
    const refs = p.hand.map((_, i) => seat + "-" + p.epoch + "-" + i);
    s = step(s, seat, {
      kind: "placement",
      active: refs[0]!,
      bench: seat === "A" ? scenario.bench.map((i) => refs[i]!) : [],
    });
  }
  if (scenario.attach) s = attach(s, scenario.attach);
  if (scenario.suppressed) {
    expect(queryEffectiveAbilities(rulesPosition(s), s.players.A.active!)).toEqual([]);
    expect(
      queryEffectiveAbilities(rulesPosition(s), s.players.B.active!).map((a) => scriptId(a.script)),
    ).toContain("gas");
    s = tool(s, "cn:10");
    expect(queryEffectiveMaxHP(rulesPosition(s), s.players.A.active!)).toBe(140);
  }
  if (scenario.stadium) s = stadium(s, scenario.stadium);
  if (scenario.suppressed)
    expect(queryEffectiveMaxHP(rulesPosition(s), s.players.A.active!)).toBe(100);
  return s;
}
export { checkState, drive } from "./dsl-composability-traversal.js";
