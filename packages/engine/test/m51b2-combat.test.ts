import { DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import { expect, test } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  createMatch,
  handRefs,
  legalActions,
  queryEffectiveAttackCost,
  readMatch,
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
    attacks: [alternate],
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
  { ...id("protected"), ...basic, attacks: [], protections: { preventAttackDamage: true } },
  {
    ...id("second response"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
    onActiveAttackDamage: [
      {
        kind: "sequence",
        nodes: [
          { kind: "draw_cards", count: 1 },
          { kind: "move_hand", destination: "discard", side: "self", count: 1 },
        ],
      },
    ],
  },
];
const deck = (opening: string[]) => [
  ...opening,
  ...Array<string>(60 - opening.length).fill("cn:6"),
];
const permutation = Array.from({ length: 60 }, (_, i) => i);
function open(tape: boolean[] = [], reroll = false, protectedHost = false) {
  const cfg: MatchConfig = {
    matchId: "m51b2-combat",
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
      A: deck(["cn:1", reroll ? "cn:7" : "cn:3", "cn:6", "cn:8"]),
      B: deck([protectedHost ? "cn:9" : "cn:2", "cn:3", "cn:4", "cn:5", "cn:10", "cn:4"]),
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
function ready({
  target = 0,
  suppressed = false,
  tape = [] as boolean[],
  reroll = false,
  protectedHost = false,
} = {}) {
  let s = act(open(tape, reroll, protectedHost), { kind: "pass" });
  s = act(s, { kind: "tool", card: handRefs(s, "B")[0]!, target });
  if (suppressed) s = act(s, { kind: "stadium", card: handRefs(s, "B")[0]! });
  return act(s, { kind: "pass" });
}
function prompt(s: MatchState, seat: SeatId) {
  if (s.next.type !== "decision") throw Error("expected decision");
  return s.next.group.prompts.find((p) => p.seat === seat)!;
}
function pickTarget(s: MatchState, seat: SeatId) {
  const p = prompt(s, seat);
  return p.kind === "resolve"
    ? answer(s, seat, { kind: "resolve", index: 0 })
    : answer(s, seat, { kind: "select_target", target: String(p.options[0]) });
}
function recover(s: MatchState) {
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  const r = restoreMatch(JSON.parse(JSON.stringify(s)), s.config, DEFAULT_RULE_SCRIPTS);
  if (r.status !== "restored") throw Error(r.status);
  expect(replayMatch(s.config, s.inputs, s, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
  return r.state;
}

test.each([0, 1, 41])("G11 consumes exactly %i Heads then Tails without a cap", (heads) => {
  const s = ready({ tape: [...Array<boolean>(heads).fill(true), false], suppressed: true });
  const hit = act(s, { kind: "attack", attack: "coin" });
  expect(hit.random.records.slice(3).map((r) => r.result)).toEqual([
    ...Array<boolean>(heads).fill(true),
    false,
  ]);
  const damage = hit.events.findLast((e) => e.type === "damage");
  if (heads) expect(damage?.trace.D6).toBe(heads * 20);
  else expect(damage).toBeUndefined();
  recover(hit);
});
test.each([0, 2])("G11 additive coin damage with %i Heads", (heads) => {
  const s = ready({ tape: [...Array<boolean>(heads).fill(true), false], suppressed: true });
  const hit = act(s, { kind: "attack", attack: "coin-plus" });
  expect(hit.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(30 + heads * 30);
  recover(hit);
});

test("G11 reroll replaces the entire unbounded group, not one coin", () => {
  const s = ready({ tape: [true, true, false, true, false], suppressed: true, reroll: true });
  const offered = act(s, { kind: "attack", attack: "coin" });
  expect(offered.progress.task).toEqual({ kind: "reroll" });
  const resolved = answer(recover(offered), "A", { kind: "resolve", index: 1 });
  const rounds = resolved.progress.coins.at(-1)?.rounds;
  expect(
    rounds?.map((round) => ({
      invalidated: round.invalidated,
      adopted: round.flips.map((flip) => flip.adopted),
    })),
  ).toEqual([
    { invalidated: true, adopted: [true, true, false] },
    { invalidated: false, adopted: [true, false] },
  ]);
  expect(resolved.events.findLast((e) => e.type === "damage")?.trace.D6).toBe(20);
  recover(resolved);
});

test("G01 uses the same effective cost for legality and calculation, then resets next turn", () => {
  let s = open();
  s = act(s, { kind: "attach", card: handRefs(s, "A")[0]!, target: 1 });
  s = act(act(s, { kind: "pass" }), { kind: "pass" });
  expect(queryEffectiveAttackCost(s, s.players.A.bench[0]!, alternate)).toEqual([1, 11, 11]);
  s = act(s, { kind: "retreat", bench: 0, discard: [] });
  expect(queryEffectiveAttackCost(s, s.players.A.active!, alternate)).toEqual([1]);
  expect(legalActions(s, "A", DEFAULT_RULE_SCRIPTS)).toContainEqual({
    kind: "attack",
    attack: "alternate",
  });
  recover(s);
  s = act(act(s, { kind: "pass" }), { kind: "pass" });
  expect(queryEffectiveAttackCost(s, s.players.A.active!, alternate)).toEqual([1, 11, 11]);
  expect(legalActions(s, "A", DEFAULT_RULE_SCRIPTS)).not.toContainEqual({
    kind: "attack",
    attack: "alternate",
  });
  recover(s);
});

test("G01 a Trainer switch follows the Active's same-turn bench arrival", () => {
  let s = open();
  s = act(s, { kind: "attach", card: handRefs(s, "A")[0]!, target: 1 });
  s = act(act(s, { kind: "pass" }), { kind: "pass" });
  const card = s.players.A.hand.findIndex((id) => s.instances[id]!.printId === "cn:8");
  s = act(s, { kind: "trainer", cards: [handRefs(s, "A")[card]!] });
  s = pickTarget(recover(s), "A");
  expect(queryEffectiveAttackCost(s, s.players.A.active!, alternate)).toEqual([1]);
  expect(legalActions(s, "A", DEFAULT_RULE_SCRIPTS)).toContainEqual({
    kind: "attack",
    attack: "alternate",
  });
  recover(s);
});

test("G17 the damaged player orders independent generic A6 responses, each keeps its source", () => {
  let s = act(open(), { kind: "pass" });
  s = act(s, { kind: "tool", card: handRefs(s, "B")[0]!, target: 0 });
  const index = s.players.B.hand.findIndex((id) => s.instances[id]!.printId === "cn:10");
  s = act(s, { kind: "tool", card: handRefs(s, "B")[index]!, target: 0 });
  s = act(s, { kind: "pass" });
  const ordered = act(s, { kind: "attack", attack: "normal" });
  expect(ordered.window).toBe("A6");
  expect(prompt(ordered, "B")).toMatchObject({ kind: "choose_order", options: [0, 1] });
  const witness = ordered.events.findLast((event) => event.type === "damage")?.responses;
  expect(witness).toEqual(ordered.progress.damageResponses);
  const fake = structuredClone(ordered);
  fake.progress.damageResponses![0]!.card = fake.players.B.hand.find(
    (id) => fake.instances[id]!.printId === "cn:4",
  )!;
  expect(checkInvariants(fake, DEFAULT_RULE_SCRIPTS)).toContainEqual({
    code: "I06",
    detail: "pending damage responses",
  });
  expect(restoreMatch(fake, ordered.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  const nested = answer(recover(ordered), "B", { kind: "choose_order", order: [1, 0] });
  expect(nested.current).toBe("A");
  expect(nested.players.B.hand.length).toBe(ordered.players.B.hand.length + 1);
  expect(nested.players.A.hand).toEqual(ordered.players.A.hand);
  expect(nested.stack.map((frame) => frame.controller)).toEqual(["B", "B"]);
  expect(nested.stack[0]?.sourceCards).toEqual([witness![1]!.card]);
  expect(prompt(nested, "B").options).toEqual(handRefs(nested, "B"));
  const first = answer(recover(nested), "B", {
    kind: "select_cards",
    cards: [handRefs(nested, "B")[0]!],
  });
  expect(first.stack[0]?.sourceCards).toEqual([witness![0]!.card]);
  expect(prompt(first, "A").options).toEqual(handRefs(first, "A"));
  const resolved = answer(recover(first), "A", {
    kind: "select_cards",
    cards: [handRefs(first, "A")[0]!],
  });
  expect(resolved.players.A.discard).toHaveLength(1);
  expect(resolved.players.B.discard).toHaveLength(1);
  recover(resolved);
});

function assertResponse(s: MatchState) {
  expect(s.window).toBe("A6");
  const tampered = structuredClone(s);
  tampered.stack[0]!.controller = "A";
  expect(restoreMatch(tampered, s.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  const p = prompt(s, "A");
  expect(p).toMatchObject({ seat: "A", kind: "select_cards", zone: "hand", min: 1, max: 1 });
  expect(p.options).toEqual(handRefs(s, "A"));
  for (const viewer of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const view = readMatch(s, viewer, DEFAULT_RULE_SCRIPTS);
    expect(view).toMatchObject({ prompt: null, players: { A: { hand: null } } });
  }
  const wrong = advanceMatch(
    s,
    {
      actorSeat: "B",
      commandId: "wrong",
      expectedPromptGeneration: s.observerPromptSeq.B,
      payload: {
        type: "decision",
        decision: { kind: "select_cards", cards: [String(p.options[0])] },
      },
    },
    DEFAULT_RULE_SCRIPTS,
  );
  expect(wrong.status).toBe("rejected");
  const d = { kind: "select_cards", cards: [String(p.options[0])] } as const;
  const decision: Decision = { kind: d.kind, cards: [...d.cards] };
  const after = answer(recover(s), "A", decision);
  expect(after).toEqual(answer(s, "A", decision));
  expect(after.players.A.discard).toContain(s.players.A.hand[0]!);
  expect(after.players.B.discard).not.toContain(s.players.A.hand[0]!);
  return recover(after);
}

test.each(["normal", "lethal"])("G17 A6 before KO, even after %s damage", (attack) => {
  const hit = act(ready(), { kind: "attack", attack });
  expect(hit.players.B.active?.damageCounters).toBe(attack === "lethal" ? 10 : 3);
  expect(hit.events.some((e) => e.type === "knockout")).toBe(false);
  const after = assertResponse(hit);
  const discard = after.events.findLastIndex((e) => e.type === "cardsDiscarded" && e.seat === "A");
  const knockout = after.events.findIndex((e) => e.type === "knockout");
  if (attack === "lethal") expect(knockout).toBeGreaterThan(discard);
});
test.each(["zero", "counters"])("G17 no response to %s", (attack) => {
  const hit = act(ready(), { kind: "attack", attack });
  expect(hit.next).toEqual({ type: "action", seat: "B" });
  expect(hit.players.A.discard).toHaveLength(0);
  recover(hit);
});
test("G17 no response when tool host is Benched or its text suppressed", () => {
  const bench = pickTarget(act(ready({ target: 1 }), { kind: "attack", attack: "bench" }), "A");
  expect(bench.players.B.bench[0]?.damageCounters).toBe(3);
  expect(bench.next).toEqual({ type: "action", seat: "B" });
  recover(bench);
  const silenced = act(ready({ suppressed: true }), { kind: "attack", attack: "normal" });
  expect(silenced.players.B.active?.damageCounters).toBe(3);
  expect(silenced.next).toEqual({ type: "action", seat: "B" });
  recover(silenced);
  const prevented = act(ready({ protectedHost: true }), { kind: "attack", attack: "normal" });
  expect(prevented.players.B.active?.damageCounters).toBe(0);
  expect(prevented.next).toEqual({ type: "action", seat: "B" });
  recover(prevented);
});
test("G17 FAQ: capture the damaged Active, even when A5 switches it to Bench", () => {
  const before = ready();
  const hit = act(before, { kind: "attack", attack: "after-switch" });
  expect(hit.window).toBe("A5");
  expect(hit.progress.damageResponses).toHaveLength(1);
  const exchanged = pickTarget(recover(hit), "A");
  expect(exchanged.players.B.bench[0]?.id).toBe(before.players.B.active?.id);
  assertResponse(exchanged);
});
test("G17 FAQ: a Benched holder dragged in before damage also responds", () => {
  const before = ready({ target: 1 });
  const switching = act(before, { kind: "attack", attack: "before-switch" });
  const hit = pickTarget(recover(switching), "B");
  expect(hit.players.B.active?.id).toBe(before.players.B.bench[0]?.id);
  assertResponse(hit);
});
