import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { effectNode } from "@open-poke-dojo/cards";
import { definition as cardDefinition } from "../../cards/src/package/definition.js";
import { attack as attackSchema } from "../../cards/src/package/schema-slots.js";
import { effects } from "../../cards/src/package/schema-effects.js";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import {
  advanceMatch,
  createMatch,
  legalActions,
  handRefs,
  readMatch,
  queryEffectiveRetreat,
  type AttackSlotDefinition,
  type AbilitySlotId,
  type CardDefinition,
  type EffectNode,
  type MatchConfig,
  type MatchState,
  type Action,
  type CardPredicate,
  type ObserverRole,
} from "@open-poke-dojo/engine";
import { command, opening, permutation } from "../src/index.js";
import { ref } from "./scenarios.js";
import {
  identity,
  mon,
  trainer,
  catalogFor,
  checkState,
  drive,
} from "./dsl-composability-fixture.js";

const predicate: CardPredicate = {
  kind: "all",
  predicates: [
    { kind: "category", value: "pokemon" },
    { kind: "hasAttackName", value: "Party" },
  ],
};
const heal = (target: "source" | "own_board", amount = 20): EffectNode => ({
  kind: "heal",
  target,
  amount,
});
const guard: EffectNode = {
  kind: "modifier",
  side: "self",
  modifier: {
    kind: "prevent_attack_damage",
    scope: "entity",
    value: 1,
    duration: "until_end_of_opponent_next_turn",
  },
};
const strip: EffectNode = {
  kind: "remove_field_card",
  scope: "opponent_active",
  all: true,
  targets: ["pokemon_tool"],
  destination: "discard",
};
const move = (id: string, patch: Partial<AttackSlotDefinition> = {}): AttackSlotDefinition => ({
  id,
  name: id,
  cost: [],
  damage: 10,
  ...patch,
});
const creature = (
  id: string,
  attacks: AttackSlotDefinition[],
  patch: Partial<Extract<CardDefinition, { category: "pokemon" }>> = {},
): CardDefinition => {
  const d = mon(id);
  if (d.category !== "pokemon") throw Error("fixture error");
  return { ...d, hp: 300, attacks, ...patch };
};
type Probe = {
  attack?: AttackSlotDefinition;
  cost?: EffectNode[];
  matched?: boolean;
  benchHeal?: boolean;
  protected?: boolean;
};
function config(p: Probe): MatchConfig {
  const f = creature("attacker", [p.attack ?? move("attack")]);
  const bench = creature(
    "bench",
    [p.attack ?? move("attack")],
    p.benchHeal
      ? {
          abilities: [
            {
              id: "heal" as AbilitySlotId,
              name: "Heal",
              quota: "entity",
              activation: { trigger: "manual", effect: [heal("source")] },
            },
          ],
        }
      : {},
  );
  const foe = creature(
    "rival",
    [
      move("normal", { damage: 40, targets: { benchDamage: 20, all: true } }),
      move("piercing", { damage: 40, ignore: { defenderEffects: true } }),
    ],
    {
      retreat: 1,
      staticModifiers: [{ kind: "tool_limit", scope: "self", limit: 2 }],
      ...(p.protected ? { protections: { preventAttackEffects: true } } : {}),
    },
  );
  const defs = [
    f,
    bench,
    foe,
    creature("rival-bench", [], { retreat: 2 }),
    { ...identity("single"), category: "energy", basic: true, provides: [4] },
    {
      ...identity("double"),
      category: "energy",
      basic: false,
      energyProfile: { units: [[11], [11]] },
    },
    creature("party", [move("Party")]),
    creature("not-party", []),
    trainer("payment", p.cost ?? [{ kind: "draw_cards", count: 1 }]),
    {
      ...identity("tool"),
      category: "trainer",
      subtype: "pokemon_tool",
      requires: "none",
      effect: [],
      hpBonus: 40,
      staticModifiers: [{ kind: "damage_in", scope: "self", delta: -20 }],
    },
    {
      ...identity("mine"),
      category: "trainer",
      subtype: "stadium",
      requires: "none",
      effect: [],
      staticModifiers: [
        { kind: "retreat_delta", scope: "both_boards", delta: 2, activeOnly: true },
      ],
    },
  ].map((d) => cardDefinition.parse(d));
  const deck = (opening: string[]) => [
    ...opening,
    ...Array<string>(60 - opening.length).fill("cn:5"),
  ];
  const c: MatchConfig = {
    matchId: "m52b-dsl",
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
      A: deck([
        "cn:1",
        "cn:2",
        "cn:6",
        p.matched === false ? "cn:8" : "cn:7",
        "cn:9",
        "cn:11",
        "cn:7",
      ]),
      B: deck(["cn:3", "cn:4", "cn:10", "cn:10", "cn:10", "cn:5", "cn:5"]),
    },
    random: {
      version: "scripted-tape-v1",
      tape: [true, permutation(), permutation(), true, false, true, true, false, true],
    },
  };
  expect(auditContentBundle(c.content, catalogFor(defs), [], c.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  expect(createMatch(c, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
  return c;
}
function act(s: MatchState, action: Action) {
  expect(legalActions(s, s.current, DEFAULT_RULE_SCRIPTS)).toContainEqual(action);
  const restored = checkState(s);
  const input = command(s, s.current, action);
  const next = advanceMatch(s, input, DEFAULT_RULE_SCRIPTS);
  if (next.status !== "candidate") throw Error(next.status);
  expect(advanceMatch(restored, input, DEFAULT_RULE_SCRIPTS)).toEqual(next);
  checkState(next.state);
  return next.state;
}
function ready(p: Probe = {}, energy = false, tools = 0, mine = false) {
  let s = opening(config(p), [1], [1]);
  if (energy) s = act(s, { kind: "attach", card: ref(s, "cn:6"), target: 0 });
  if (mine) s = act(s, { kind: "stadium", card: ref(s, "cn:11") });
  s = act(s, { kind: "pass" });
  for (let i = 0; i < tools; i++) s = act(s, { kind: "tool", card: ref(s, "cn:10"), target: 0 });
  if (mine) s = act(s, { kind: "tool", card: ref(s, "cn:10"), target: 1 });
  s = act(s, { kind: "attack", attack: "normal" });
  expect(s.current).toBe("A");
  return s;
}
const checkTerminal = (s: MatchState) => expect(drive(s)).toBeGreaterThan(0);

test.each([{}, { destination: "lost_zone" }] as const)(
  "M5.2b %s predicate + unrestricted cost P1-P4",
  (destination) => {
    const cost: EffectNode[] = [
      { kind: "pay_discard_cost", ...destination, count: 1, predicate },
      { kind: "pay_discard_cost", count: 1 },
      { kind: "draw_cards", count: 1 },
    ];
    const s = ready({ cost });
    const action: Action = { kind: "trainer", cards: [ref(s, "cn:9")] };
    const next = act(s, action);
    if (next.next.type !== "decision") throw Error("missing predicate payment prompt");
    const prompt = next.next.group.prompts[0]!;
    const refs = handRefs(next, "A");
    expect(prompt.options).toEqual(
      refs.filter((_, i) => next.instances[next.players.A.hand[i]!]!.printId === "cn:7"),
    );
    checkTerminal(next);
  },
);
test("M5.2b mismatched hand predicates reject declaration P1-P4", () => {
  const cost: EffectNode[] = [
    { kind: "pay_discard_cost", count: 2, predicate },
    { kind: "draw_cards", count: 1 },
  ];
  const s = ready({ cost, matched: false });
  const action: Action = { kind: "trainer", cards: [ref(s, "cn:9")] };
  checkState(s);
  expect(legalActions(s, "A", DEFAULT_RULE_SCRIPTS)).not.toContainEqual(action);
  expect(advanceMatch(s, command(s, "A", action), DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
});
test.each(["source", "own_board"] as const)(
  "M5.2b heal %s + immunity, fixed/dynamic coin damage P1-P4",
  (target) => {
    for (const [mode, energy] of [
      ["fixed", false],
      ["dynamic", false],
      ["dynamic", true],
    ] as const) {
      const spec: AttackSlotDefinition = move("attack", {
        coin: {
          count: mode === "fixed" ? 3 : { kind: "attached_energy_units", scope: "self" },
          per: 20,
        },
        a5Effect: [heal(target), guard],
      });
      const s = ready({ attack: spec }, energy);
      const hit = act(s, { kind: "attack", attack: "attack" });
      const count = mode === "fixed" ? 3 : energy ? 2 : 0;
      expect(hit.progress.coins.at(-1)?.count ?? 0).toBe(count);
      expect(hit.players.B.active!.damageCounters).toBe(count === 3 ? 5 : count === 2 ? 3 : 1);
      expect(hit.players.A.active!.damageCounters).toBe(2);
      expect(hit.players.A.bench[0]!.damageCounters).toBe(target === "source" ? 2 : 0);
      checkTerminal(hit);
      for (const piercing of [false, true]) {
        const incoming = act(hit, { kind: "attack", attack: piercing ? "piercing" : "normal" });
        expect(incoming.players.A.active!.damageCounters).toBe(piercing ? 6 : 2);
        expect(incoming.modifiers.some((m) => m.kind === "prevent_attack_damage")).toBe(false);
        checkTerminal(incoming);
      }
    }
  },
);
test("M5.2b benched manual ability heals source, not Active P1-P4", () => {
  const s = ready({ benchHeal: true });
  const next = act(s, { kind: "ability", target: 1, slot: "heal" });
  expect(next.players.A.bench[0]!.damageCounters).toBe(0);
  expect(next.players.A.active!.damageCounters).toBe(4);
  checkTerminal(next);
});
const viewers = [
  { role: "player", seat: "A" },
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const satisfies readonly ObserverRole[];
test.each([0, 1, 2])(
  "M5.2b remove_field_card all (%i tools) before effective_retreat damage P1-P4",
  (tools) => {
    const a = move("attack", {
      preDamageEffect: [strip],
      damageExpr: {
        kind: "add",
        terms: [
          {
            kind: "mul",
            factor: 10,
            expr: { kind: "effective_retreat", scope: "opponent_active" },
          },
          {
            kind: "if",
            cond: { kind: "lost_on_last_opponent_turn", byAttackDamage: true, predicate },
            then: { kind: "const", value: 90 },
          },
          {
            kind: "if",
            cond: { kind: "moved_to_active_this_turn" },
            then: { kind: "const", value: 80 },
          },
        ],
      },
    });
    for (const protectedTarget of [false, true]) {
      const s = ready({ attack: a, protected: protectedTarget }, false, tools, true);
      for (const seat of ["A", "B"] as const) {
        expect(queryEffectiveRetreat(s, s.players[seat].active!)).toBe(seat === "A" ? 2 : 3);
        expect(queryEffectiveRetreat(s, s.players[seat].bench[0]!)).toBe(seat === "A" ? 0 : 2);
      }
      for (const observer of viewers) {
        const v = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
        if (v.role === "verifier") throw Error("unexpected verifier");
        for (const seat of ["A", "B"] as const) {
          expect(v.players[seat].active).toHaveProperty("retreatCost", seat === "A" ? 2 : 3);
          expect(v.players[seat].bench[0]).toHaveProperty("retreatCost", seat === "A" ? 0 : 2);
        }
      }
      const hit = act(s, { kind: "attack", attack: "attack" });
      expect(hit.players.B.active!.attachments).toHaveLength(protectedTarget ? tools : 0);
      expect(hit.players.B.bench[0]!.attachments).toHaveLength(1);
      expect(hit.players.B.active!.damageCounters).toBe(
        protectedTarget ? Math.max(0, 4 - 2 * tools) : 4,
      );
      checkTerminal(hit);
    }
  },
);

test.each([
  { ...heal("source"), amount: 0 },
  { ...heal("source"), amount: 15 },
  { ...heal("own_board"), amount: -10 },
  { kind: "pay_discard_cost", count: 1, predicate, filter: "energy" },
  { ...strip, scope: undefined },
  { ...strip, max: 1 },
  { ...strip, targets: ["stadium"] },
  { ...strip, targets: ["pokemon_tool", "stadium"] },
])("M5.2b reject contradictory or invalid effect $kind", (node) =>
  expect(effectNode.safeParse(node).success).toBe(false),
);
test.each(
  [
    [
      { kind: "pay_discard_cost", count: 1 },
      { kind: "pay_discard_cost", count: 1, predicate },
    ],
    [
      { kind: "pay_discard_cost", count: 1, predicate },
      { kind: "pay_discard_cost", destination: "lost_zone", count: 1, filter: "energy" },
    ],
    [
      { kind: "pay_discard_cost", count: 1, predicate },
      { kind: "pay_discard_cost", count: 1, predicate },
    ],
  ].map((nodes) => ({ nodes })),
)("M5.2b reject unsafe cost ordering / jointly ambiguous restricted payments", ({ nodes }) => {
  expect(nodes.every((n) => effectNode.safeParse(n).success)).toBe(true);
  expect(effects().safeParse(nodes).success).toBe(false);
});
test.each([
  { coin: { count: 0, per: 20 } },
  { coin: { count: 1.5, per: 20 } },
  { coin: { count: 3, per: 15 } },
  { coin: { count: 3, per: 0 } },
  { coin: { count: 3, per: 20 }, failOnTails: true },
  { coin: { count: 3, per: 20 }, coinDamageUntilTails: { per: 20 } },
  { coin: { count: 3, per: 20 }, rpsDamage: true },
  { coin: { count: 3, per: 20 }, preDamageEffect: [strip] },
])("M5.2b rejects conflicting / invalid coin damage formula", (patch) =>
  expect(attackSchema.safeParse({ ...move("attack"), ...patch }).success).toBe(false),
);
