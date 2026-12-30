import { rulesPosition, DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import { stateDigest } from "../src/state/evidence.js";
import { expect, test } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  createMatch,
  handRefs,
  queryEffectiveMaxHP,
  replayMatch,
  readMatch,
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
} from "../src/index.js";

const id = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
const basic = {
  category: "pokemon" as const,
  basic: true,
  hp: 100,
  attribute: 5 as const,
  weakness: null,
  resistance: null,
  retreat: 0,
  abilities: [],
};
const move = (id: string, patch: Partial<AttackSlotDefinition> = {}): AttackSlotDefinition => ({
  id,
  name: id,
  damage: 30,
  cost: [],
  ...patch,
});

const defs: CardDefinition[] = [
  {
    ...id("attacker"),
    ...basic,
    attacks: [
      move("hit"),
      move("wound", { damage: 180 }),
      move("lethal", { damage: 250 }),
      move("bench", { targets: { zone: "opponent_bench" } }),
      move("counters", {
        damage: 0,
        a5Effect: [
          { kind: "select_target", side: "opponent", zone: "active" },
          { kind: "place_counter", count: 3 },
        ],
      }),
    ],
  },
  { ...id("recipient"), ...basic, attacks: [move("hit", { damage: 80 })] },
  { ...id("backup"), ...basic, attacks: [move("hit")] },
  {
    ...id("response"),
    category: "energy",
    basic: false,
    energyProfile: { units: [[5]], onActiveAttackDamageAttribute: 5 },
    onActiveAttackDamage: [{ kind: "place_counter", count: 2 }],
  },
  { ...id("steel"), category: "energy", basic: true, provides: [8] },
  {
    ...id("silence"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
    stadiumRule: "suppress_energy",
  },
  {
    ...id("trap"),
    ...basic,
    hp: 170,
    prizes: 2,
    abilities: [
      {
        id: "skin" as AbilitySlotId,
        name: "skin",
        staticModifiers: [{ kind: "max_hp", scope: "self", delta: 20, perAttachedEnergy: 8 }],
      },
    ],
    attacks: [
      move("trap", {
        damage: 60,
        a5Effect: [
          {
            kind: "modifier",
            side: "self",
            modifier: {
              kind: "retaliate_counters",
              scope: "entity",
              duration: "until_end_of_opponent_next_turn",
              value: 12,
            },
          },
        ],
      }),
    ],
  },
  {
    ...id("tool"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    onActiveAttackDamage: [{ kind: "draw_cards", count: 1 }],
  },
  {
    ...id("gas"),
    ...basic,
    abilities: [{ id: "gas" as AbilitySlotId, name: "gas", script: "gas" }],
    attacks: [move("hit")],
  },
  { ...id("wrongType"), ...basic, attribute: 1, attacks: [move("hit")] },
];
const deck = (opening: string[]) => [
  ...opening,
  ...Array<string>(60 - opening.length).fill("cn:5"),
];
function act(s: MatchState, action: Action) {
  const r = advanceMatch(
    s,
    {
      actorSeat: s.current,
      commandId: "v" + s.commitVersion,
      expectedCommitVersion: s.commitVersion,
      payload: { type: "action", action },
    },
    DEFAULT_RULE_SCRIPTS,
  );
  if (r.status !== "candidate") throw Error(r.status);
  return r.state;
}
function answer(s: MatchState, decision: Decision) {
  if (s.next.type !== "decision") throw Error("no prompt");
  const group = s.next.group;
  const seat = group.prompts.find((p) => !group.sealed[p.seat])!.seat;
  const r = advanceMatch(
    s,
    {
      actorSeat: seat,
      commandId: "v" + s.commitVersion,
      expectedPromptGeneration: s.observerPromptSeq[seat],
      payload: { type: "decision", decision },
    },
    DEFAULT_RULE_SCRIPTS,
  );
  if (r.status !== "candidate") throw Error(r.status);
  return r.state;
}
function open(target = "cn:2", attacker = "cn:1", bench = "cn:3") {
  const permutation = Array.from({ length: 60 }, (_, i) => i);
  const cfg: MatchConfig = {
    matchId: "m52c1-damage",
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
      A: deck([attacker, bench, "cn:5", "cn:5"]),
      B: deck([target, "cn:3", "cn:4", "cn:4", "cn:6", "cn:8", "cn:5"]),
    },
    random: { version: "scripted-tape-v1", tape: [true, permutation, permutation] },
  };
  let s = createMatch(cfg, DEFAULT_RULE_SCRIPTS).state;
  s = answer(s, { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const) {
    const refs = handRefs(s, seat);
    s = answer(s, { kind: "placement", active: refs[0]!, bench: [refs[1]!] });
  }
  return act(s, { kind: "pass" });
}
function ref(s: MatchState, print: string) {
  return handRefs(s, s.current)[
    s.players[s.current].hand.findIndex((c) => s.instances[c]!.printId === print)
  ]!;
}
function attach(s: MatchState, print: string, target = 0) {
  return act(s, { kind: "attach", card: ref(s, print), target });
}
function recover(s: MatchState) {
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  expect(restoreMatch(JSON.parse(JSON.stringify(s)), s.config, DEFAULT_RULE_SCRIPTS).status).toBe(
    "restored",
  );
  expect(replayMatch(s.config, s.inputs, s, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
  for (const viewer of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const view = readMatch(s, viewer, DEFAULT_RULE_SCRIPTS);
    if (view.role === "verifier") throw Error("unexpected verifier");
    expect(
      Object.keys(s.instances).some((id) => JSON.stringify(view).includes(JSON.stringify(id))),
    ).toBe(false);
    for (const seat of ["A", "B"] as const)
      if (viewer.role !== "player" || viewer.seat !== seat)
        expect(view.players[seat].hand).toBeNull();
    if (viewer.role !== "player") expect(view.prompt).toBeNull();
  }
}
test.each([
  { target: "cn:2", slot: 0, silence: false, damage: 2 },
  { target: "cn:10", slot: 0, silence: false, damage: 0 },
  { target: "cn:2", slot: 1, silence: false, damage: 0 },
  { target: "cn:2", slot: 0, silence: true, damage: 0 },
])("special Energy damage response constraints %o", ({ target, slot, silence, damage }) => {
  let s = attach(open(target), "cn:4", slot);
  if (silence) s = act(s, { kind: "stadium", card: ref(s, "cn:6") });
  s = act(s, { kind: "pass" });
  s = act(s, { kind: "attack", attack: slot === 1 ? "bench" : "hit" });
  if (s.next.type === "decision")
    s = answer(s, { kind: "select_target", target: String(s.next.group.prompts[0]!.options[0]) });
  expect(s.players.A.active?.damageCounters).toBe(damage);
  recover(s);
});
test("multiple special Energy and tool responses are ordered and replayable", () => {
  let s = open();
  s = attach(s, "cn:4");
  s = act(s, { kind: "tool", card: ref(s, "cn:8"), target: 0 });
  s = act(act(s, { kind: "pass" }), { kind: "pass" });
  s = attach(s, "cn:4");
  s = act(s, { kind: "pass" });
  s = act(s, { kind: "attack", attack: "hit" });
  expect(s.window).toBe("A6");
  expect(s.progress.damageResponses).toHaveLength(3);
  recover(s);
  s = answer(s, { kind: "choose_order", order: [2, 0, 1] });
  expect(s.players.A.active?.damageCounters).toBe(4);
  recover(s);
});
test("dynamic metallic skin HP follows effective energy and opposing gas", () => {
  let s = open("cn:7");
  expect(queryEffectiveMaxHP(rulesPosition(s), s.players.B.active!)).toBe(170);
  s = attach(s, "cn:5");
  expect(queryEffectiveMaxHP(rulesPosition(s), s.players.B.active!)).toBe(190);
  recover(s);
  let gas = open("cn:7", "cn:9");
  gas = attach(gas, "cn:5");
  expect(queryEffectiveMaxHP(rulesPosition(gas), gas.players.B.active!)).toBe(170);
  recover(gas);
});
test("retaliation is recorded as counters in A6 even on a lethal attack", () => {
  let s = open("cn:7");
  s = act(s, { kind: "attack", attack: "trap" });
  s = act(s, { kind: "attack", attack: "lethal" });
  const knockouts = s.events.filter((e) => e.type === "knockout");
  expect(knockouts.map((e) => e.seat).sort()).toEqual(["A", "B"]);
  expect(
    s.events.some((e) => e.type === "damageCountersPlaced" && e.seat === "A" && e.count === 12),
  ).toBe(true);
  recover(s);
});
test("retaliation expires after the next opponent turn", () => {
  let s = open("cn:7");
  s = act(s, { kind: "attack", attack: "trap" });
  s = act(s, { kind: "pass" });
  expect(s.modifiers.some((m) => m.kind === "retaliate_counters")).toBe(false);
  recover(s);
});

test("A5 counter placement does not reserve attack-damage responses", () => {
  let s = act(attach(open(), "cn:4"), { kind: "pass" });
  s = act(s, { kind: "attack", attack: "counters" });
  if (s.next.type === "decision")
    s = answer(s, { kind: "select_target", target: String(s.next.group.prompts[0]!.options[0]) });
  expect(s.players.B.active?.damageCounters).toBe(3);
  expect(s.players.A.active?.damageCounters).toBe(0);
  recover(s);
});
test("gas switches off metallic skin immediately and the checkpoint resolves the lost HP KO", () => {
  let s = act(attach(open("cn:7", "cn:1", "cn:9"), "cn:5"), { kind: "pass" });
  s = act(s, { kind: "attack", attack: "wound" });
  expect(s.players.B.active?.damageCounters).toBe(18);
  expect(queryEffectiveMaxHP(rulesPosition(s), s.players.B.active!)).toBe(190);
  s = act(s, { kind: "pass" });
  s = act(s, { kind: "retreat", bench: 0, discard: [] });
  expect(s.events.some((e) => e.type === "knockout" && e.seat === "B")).toBe(true);
  recover(s);
});
test("an A4 hit to a benched entity with a live retaliation modifier is also witnessed", () => {
  const s = act(open("cn:7"), { kind: "attack", attack: "trap" });
  // Isolate A4's target-zone semantics from the rule that switching or retreating clears attack effects.
  const [active, bench] = [s.players.B.active!, s.players.B.bench[0]!];
  s.players.B.active = bench;
  s.players.B.bench[0] = active;
  s.receipts.at(-1)!.stateDigest = stateDigest(s);
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  let hit = act(s, { kind: "attack", attack: "bench" });
  if (hit.next.type === "decision")
    hit = answer(hit, {
      kind: "select_target",
      target: String(hit.next.group.prompts[0]!.options[0]),
    });
  expect(
    hit.events.some((e) => e.type === "damage" && e.retaliationCounters === 12 && e.bench === 0),
  ).toBe(true);
  expect(
    hit.events.some((e) => e.type === "damageCountersPlaced" && e.seat === "A" && e.count === 12),
  ).toBe(true);
  expect(checkInvariants(hit, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});
test("retreat clears attack retaliation on leaving the Active Spot", () => {
  let s = act(open("cn:7"), { kind: "attack", attack: "trap" });
  s = act(s, { kind: "pass" });
  s = act(s, { kind: "retreat", bench: 0, discard: [] });
  expect(s.modifiers.some((m) => m.kind === "retaliate_counters")).toBe(false);
  recover(s);
});

test("matching special Energy still responds to a lethal A4 blow and can KO both actives", () => {
  let s = attach(open(), "cn:4");
  s = act(s, { kind: "attack", attack: "hit" });
  s = act(s, { kind: "attack", attack: "lethal" });
  expect(
    s.events
      .filter((e) => e.type === "knockout")
      .map((e) => e.seat)
      .sort(),
  ).toEqual(["A", "B"]);
  recover(s);
});
