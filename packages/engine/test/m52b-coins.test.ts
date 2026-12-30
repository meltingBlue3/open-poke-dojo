import { DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import { expect, test } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  createMatch,
  handRefs,
  replayMatch,
  restoreMatch,
  type Action,
  type AbilitySlotId,
  type AttackSlotDefinition,
  type CardDefinition,
  type CardDefinitionId,
  type GameplayCardId,
  type Decision,
  type MatchConfig,
  type MatchState,
  type SeatId,
} from "../src/index.js";

const id = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
const move = (id: string, patch: Partial<AttackSlotDefinition> = {}): AttackSlotDefinition => ({
  id,
  name: id,
  damage: 30,
  cost: [],
  ...patch,
});
const alternate = move("alternate", {
  cost: [1, 11, 11],
  alternateCost: { when: "moved_to_active_this_turn", cost: [1] },
});
const basic = {
  category: "pokemon" as const,
  basic: true,
  hp: 100,
  attribute: 11 as const,
  weakness: null,
  resistance: null,
  retreat: 0,
  abilities: [],
};
const attacker: CardDefinition = {
  ...id("attacker"),
  ...basic,
  attacks: [
    move("normal"),
    move("fixed", { damage: 10, coin: { count: 3, per: 20 } }),
    move("dynamic", {
      damage: 10,
      coin: { count: { kind: "attached_energy_units", scope: "self" }, per: 20 },
    }),
    move("guard", {
      damage: 0,
      a5Effect: [
        {
          kind: "modifier",
          side: "self",
          modifier: {
            kind: "prevent_attack_damage",
            scope: "entity",
            duration: "until_end_of_opponent_next_turn",
            value: 1,
          },
        },
      ],
    }),
    move("lethal", { damage: 100 }),
    move("zero", { damage: 0 }),
    move("bench", { targets: { zone: "opponent_bench" } }),
    move("counters", { damage: 0, a5Effect: [{ kind: "place_counter", count: 3 }] }),
    move("after-switch", {
      a5Effect: [{ kind: "switch_active", side: "opponent", target: "active" }],
    }),
    move("before-switch", { preDamageSwitch: "opponent" }),
    move("coin", { damage: 0, coin: { count: "until_tails" as const, per: 20 } }),
    move("coin-plus", { damage: 30, coin: { count: "until_tails" as const, per: 30 } }),
  ],
};
const defs: CardDefinition[] = [
  attacker,
  {
    ...id("recipient"),
    ...basic,
    attacks: [alternate, move("normal"), move("piercing", { ignore: { defenderEffects: true } })],
    staticModifiers: [{ kind: "tool_limit", scope: "self", limit: 2 }],
  },
  { ...id("backup"), ...basic, attacks: [alternate] },
  {
    ...id("response"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    onActiveAttackDamage: [
      { kind: "move_hand", destination: "discard", side: "opponent", count: 1 },
    ],
  },
  {
    ...id("silence"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
    stadiumRule: "suppress_tools",
  },
  { ...id("energy"), category: "energy", basic: true, provides: [1] },
  {
    ...id("reroller"),
    ...basic,
    attacks: [],
    abilities: [{ id: "reroll" as AbilitySlotId, name: "reroll", script: "reroll" }],
  },
  {
    ...id("exchange"),
    category: "trainer",
    subtype: "item",
    requires: "bench",
    effect: [{ kind: "switch_active", side: "self", target: "active" }],
  },
  { ...id("double"), category: "energy", basic: false, energyProfile: { units: [[11], [11]] } },
];
const deck = (opening: string[]) => [
  ...opening,
  ...Array<string>(60 - opening.length).fill("cn:6"),
];
const permutation = Array.from({ length: 60 }, (_, i) => i);
function open(tape: boolean[] = [], reroll = false) {
  const cfg: MatchConfig = {
    matchId: "m52b-coins",
    rules: {
      version: "test",
      benchSize: 5,
      deckSize: 60,
      copyLimit: 4,
      prizeCount: 6,
      granular: false,
    },
    content: {
      version: "test",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId },
        ]),
      ),
    },
    decks: {
      A: deck(["cn:1", reroll ? "cn:7" : "cn:3", "cn:9", "cn:8"]),
      B: deck(["cn:2", "cn:3", "cn:4", "cn:5", "cn:4"]),
    },
    random: { version: "scripted-tape-v1", tape: [true, permutation, permutation, ...tape] },
  };
  let s = createMatch(cfg, DEFAULT_RULE_SCRIPTS).state;
  s = answer(s, "A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const) {
    const refs = handRefs(s, seat);
    s = answer(s, seat, { kind: "placement", active: refs[0]!, bench: [refs[1]!] });
  }
  return s;
}
function act(s: MatchState, action: Action) {
  const next = advanceMatch(
    s,
    {
      actorSeat: s.current,
      commandId: "v" + s.commitVersion,
      expectedCommitVersion: s.commitVersion,
      payload: { type: "action", action },
    },
    DEFAULT_RULE_SCRIPTS,
  );
  if (next.status !== "candidate") throw Error("action " + next.status);
  return next.state;
}
function answer(s: MatchState, seat: SeatId, decision: Decision) {
  const next = advanceMatch(
    s,
    {
      actorSeat: seat,
      commandId: "v" + s.commitVersion,
      expectedPromptGeneration: s.observerPromptSeq[seat],
      payload: { type: "decision", decision },
    },
    DEFAULT_RULE_SCRIPTS,
  );
  if (next.status !== "candidate") throw Error("decision " + next.status);
  return next.state;
}
function ready({ target = 0, suppressed = false, tape = [] as boolean[], reroll = false } = {}) {
  let s = act(open(tape, reroll), { kind: "pass" });
  s = act(s, { kind: "tool", card: handRefs(s, "B")[0]!, target });
  if (suppressed) s = act(s, { kind: "stadium", card: handRefs(s, "B")[0]! });
  return act(s, { kind: "pass" });
}
function recover(s: MatchState) {
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  const r = restoreMatch(JSON.parse(JSON.stringify(s)), s.config, DEFAULT_RULE_SCRIPTS);
  if (r.status !== "restored") throw Error(r.status);
  expect(replayMatch(s.config, s.inputs, s, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
  return r.state;
}

test.each([false, true])("fixed coin count uses all adopted flips (reroll=%s)", (reroll) => {
  const state = ready({ tape: [true, false, true, false, true, false], suppressed: true, reroll });
  const pending = act(state, { kind: "attack", attack: "fixed" });
  const hit = reroll ? answer(recover(pending), "A", { kind: "resolve", index: 1 }) : pending;
  expect(hit.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(reroll ? 30 : 50);
  recover(hit);
});
test("dynamic zero count deals printed damage and creates no coin group", () => {
  const hit = act(ready({ suppressed: true }), { kind: "attack", attack: "dynamic" });
  expect(hit.progress.coins).toEqual([]);
  expect(hit.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(10);
  recover(hit);
});
test.each([false, true])("timed immunity is bypassed only by piercing=%s", (piercing) => {
  const guarded = act(ready({ suppressed: true }), { kind: "attack", attack: "guard" });
  const hit = act(guarded, { kind: "attack", attack: piercing ? "piercing" : "normal" });
  expect(hit.players.A.active!.damageCounters).toBe(piercing ? 3 : 0);
  expect(hit.modifiers.some((m) => m.kind === "prevent_attack_damage")).toBe(false);
  recover(hit);
});

test("dynamic count counts two units from a single attached special energy", () => {
  const s = ready({ tape: [true, false], suppressed: true });
  const attached = act(s, { kind: "attach", card: handRefs(s, "A")[0]!, target: 0 });
  const hit = act(attached, { kind: "attack", attack: "dynamic" });
  expect(hit.progress.coins.at(-1)?.count).toBe(2);
  expect(hit.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(30);
  recover(hit);
});
