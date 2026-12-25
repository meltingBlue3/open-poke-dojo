import { expect } from "vitest";
import { cardAttribute, type CardCatalogEntry } from "@open-poke-dojo/cards";
import { definition as cardDefinition } from "../../cards/src/package/definition.js";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import {
  advanceMatch,
  checkInvariants,
  createMatch,
  readMatch,
  restoreMatch,
  replayMatch,
  coin,
  shuffle,
  splitMixSeed,
  fitsCardSelection,
  queryEffectiveAbilities,
  queryEffectiveMaxHP,
  type AbilitySlotId,
  type MatchState,
  type MatchConfig,
  type EffectNode,
  type CardDefinition,
  type GameplayCardId,
  type CardDefinitionId,
  type Decision,
  type PlayerPrompt,
  type RandomState,
  type AdvanceInput,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, step } from "../src/index.js";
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
  hand: number[];
  bench: number[];
  tail: number[];
  discard?: number;
  attach?: number;
  stadium?: number;
  clearHand?: boolean;
  paid?: boolean;
  cost?: number;
  ability?: boolean;
  suppressed?: boolean;
};
export const scenarios: Scenario[] = [
  {
    name: "empty hand, full bench",
    hand: [1, 2, 6, 6, 6, 11, 7],
    bench: [1, 2, 3, 4, 5],
    tail: [3],
    clearHand: true,
  },
  {
    name: "revival and scarce energy",
    hand: [1, 2, 7, 3, 4, 5, 10],
    bench: [1],
    tail: [1, 2, 5],
    discard: 3,
  },
  {
    name: "paid card excluded",
    hand: [1, 2, 6, 6, 6, 11, 7],
    bench: [1, 2, 3, 4, 5],
    tail: [6, 5],
    discard: 2,
    paid: true,
  },
  { name: "heterogeneous", hand: [1, 2, 7, 3, 4, 5, 10], bench: [1], tail: [3, 4, 5] },
  {
    name: "duplicate restricted energy",
    hand: [1, 2, 7, 3, 5, 5, 10],
    bench: [1],
    tail: [3, 3, 4],
  },
  { name: "common host", hand: [1, 11, 7, 3, 4, 5, 10], bench: [1], tail: [3, 4, 5] },
  { name: "no matching host, empty bench", hand: [6, 7, 5, 3, 4, 10, 5], bench: [], tail: [3, 4] },
  {
    name: "full bench, single card",
    hand: [1, 2, 6, 6, 6, 11, 7],
    bench: [1, 2, 3, 4, 5],
    tail: [3],
  },
  { name: "empty deck, empty bench", hand: [1, 7, 5, 5, 5, 5, 5], bench: [], tail: [] },
  { name: "discard pool", hand: [1, 2, 7, 3, 4, 5, 10], bench: [1], tail: [3, 4, 6], discard: 2 },
  {
    name: "special energy suppressed",
    hand: [1, 2, 7, 3, 8, 5, 10],
    bench: [1],
    tail: [3, 4, 6],
    attach: 3,
    stadium: 8,
  },
  {
    name: "tool and ability suppression",
    hand: [1, 2, 7, 5, 9, 5, 10],
    bench: [1],
    tail: [3, 4, 6],
    attach: 5,
    stadium: 9,
    suppressed: true,
  },
];
export function catalogFor(defs: CardDefinition[]): Record<number, CardCatalogEntry> {
  return Object.fromEntries(
    defs.map((d, i) => [
      i + 1,
      {
        printId: i + 1,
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
function orderedDeck(desired: number[], permutation: number[]) {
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
      kind: "discard_top",
      side: "self",
      count: 46 - scenario.tail.length + (scenario.discard ?? 0),
    },
    ...(scenario.clearHand ? [{ kind: "discard_hand" as const }] : []),
  ];
  const core = cards(scenario.ability ? [] : [...prep, node, { kind: "dispose_in_use" }]);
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
      { id: "retreat-aura" as AbilitySlotId, name: "Retreat Aura", rule: "free_basic_retreat" },
    ];
    rival.abilities = [
      { id: "suppressing-aura" as AbilitySlotId, name: "Suppressing Aura", rule: "gas" },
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
    ...Array<number>(6).fill(5),
    5,
    ...Array.from({ length: 46 - scenario.tail.length }, (_, i) => 12 + Math.floor(i / 4)),
    ...scenario.tail,
  ];
  const b = [6, ...Array<number>(a.length - 1).fill(5)];
  const random = { version: "xoshiro128ss-v1" as const, seed: splitMixSeed(23) };
  let rng: RandomState = { source: random, cursor: 0, records: [] };
  rng = coin(rng, "opening");
  rng = shuffle(rng, "A", a.length);
  const deckA = orderedDeck(a, rng.records.at(-1)!.result as number[]);
  rng = shuffle(rng, "B", b.length);
  const deckB = orderedDeck(b, rng.records.at(-1)!.result as number[]);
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
          i + 1,
          { printId: i + 1, gameplayId: d.gameplayId, formats: ["probe"] },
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
  let s = createMatch(c).state;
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
    expect(queryEffectiveAbilities(s, s.players.A.active!)).toEqual([]);
    expect(queryEffectiveAbilities(s, s.players.B.active!).map((a) => a.rule)).toContain("gas");
    s = tool(s, 10);
    expect(queryEffectiveMaxHP(s, s.players.A.active!)).toBe(140);
  }
  if (scenario.stadium) s = stadium(s, scenario.stadium);
  if (scenario.suppressed) expect(queryEffectiveMaxHP(s, s.players.A.active!)).toBe(100);
  return s;
}
function subsets(options: string[], max: number): string[][] {
  const out: string[][] = [[]];
  for (const option of options) {
    out.push(...out.filter((x) => x.length < max).map((x) => [...x, option]));
  }
  return out;
}
function proposedAnswers(p: PlayerPrompt): Decision[] {
  switch (p.kind) {
    case "select_cards":
      return subsets(p.options.map(String), p.max).map((cards) => ({
        kind: "select_cards",
        cards,
      }));
    case "select_target":
      return p.options.map((target) => ({ kind: "select_target", target: String(target) }));
    case "choose_option":
      return p.options.map((option) => ({ kind: "choose_option", option: Number(option) }));
    case "resolve":
      return p.options.map((index) => ({ kind: "resolve", index: Number(index) }));
    default:
      throw Error("Unexpected prompt " + p.kind);
  }
}
export function checkState(s: MatchState) {
  expect(checkInvariants(s)).toEqual([]);
  const restored = restoreMatch(JSON.parse(JSON.stringify(s)) as MatchState, s.config);
  expect(restored.status).toBe("restored");
  if (restored.status !== "restored") throw Error("Invalid snapshot");
  // restoreMatch already verifies the entire prefix by replay; independently verify each terminal path.
  if (s.next.type === "action" || s.next.type === "ended")
    expect(replayMatch(s.config, s.inputs, s).status).toBe("verified");
  for (const observer of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const v = readMatch(s, observer);
    if (v.role === "verifier") throw Error("unexpected verifier");
    for (const seat of ["A", "B"] as const) {
      if (observer.role !== "player" || observer.seat !== seat)
        expect(v.players[seat].hand).toBeNull();
      expect(typeof v.players[seat].deck).toBe("number");
    }
    if (
      s.next.type === "decision" &&
      (observer.role !== "player" || observer.seat !== currentPrompt(s).seat)
    ) {
      expect(v.prompt).toBeNull();
      expect(v.viewing).toBeNull();
      expect(v.promptMeta).toBeNull();
    }
    const encoded = JSON.stringify(v);
    expect(Object.keys(s.instances).some((id) => encoded.includes(JSON.stringify(id)))).toBe(false);
  }
  return restored.state;
}
export function drive(s: MatchState, depth = 0): number {
  expect(depth).toBeLessThan(20);
  const restored = checkState(s);
  if (s.next.type === "action" || s.next.type === "ended") return 1;
  const input: AdvanceInput[] =
    s.next.type === "auto_continue"
      ? [
          {
            actorSeat: "system",
            commandId: "auto-" + s.commitVersion,
            expectedCommitVersion: s.commitVersion,
            payload: { type: "auto_continue" },
          },
        ]
      : proposedAnswers(currentPrompt(s)).map((d) => command(s, currentPrompt(s).seat, d));
  let accepted = 0;
  for (const cmd of input) {
    const result = advanceMatch(s, cmd);
    if (cmd.payload.type === "decision" && cmd.payload.decision.kind === "select_cards") {
      expect(result.status === "candidate").toBe(
        fitsCardSelection(currentPrompt(s), cmd.payload.decision.cards),
      );
    }
    if (result.status !== "candidate") {
      expect(result.status).toBe("rejected");
      continue;
    }
    const replayed = advanceMatch(restored, cmd);
    expect(replayed).toEqual(result);
    accepted += drive(result.state, depth + 1);
  }
  expect(accepted).toBeGreaterThan(0);
  return accepted;
}
