import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it, expect } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  clone,
  handRefs,
  readMatch,
  restoreMatch,
  replayMatch,
  legalActions,
  remainingHP,
  type MatchState,
  type Decision,
  type MatchConfig,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { validateDeck } from "@open-poke-dojo/rules";
import {
  opening,
  currentPrompt as prompt,
  trainerAction,
  step,
  command,
  example,
} from "../src/index.js";
function use(s: MatchState, id: string) {
  return step(s, s.current, trainerAction(s, id));
}
function answer(s: MatchState, d: Decision) {
  return step(s, prompt(s).seat, d);
}
function target(s: MatchState) {
  return answer(s, { kind: "select_target", target: String(prompt(s).options[0]) });
}
function cold(s: MatchState) {
  const r = restoreMatch(clone(s), s.config, DEFAULT_RULE_SCRIPTS);
  if (r.status !== "restored") throw Error(JSON.stringify(r));
  expect(r.state).toEqual(s);
  return r.state;
}
function verify(s: MatchState) {
  expect(replayMatch(s.config, s.inputs, s, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
}
function reject(s: MatchState, d: Decision, seat = prompt(s).seat) {
  const before = clone(s);
  const r = advanceMatch(s, command(s, seat, d), DEFAULT_RULE_SCRIPTS);
  expect(r.status).toBe("rejected");
  expect(r.state).toEqual(before);
  expect(r.events).toEqual([]);
}
function tape(c: MatchConfig, ...items: (boolean | number[])[]) {
  if (c.random.version === "scripted-tape-v1") c.random.tape.push(...items);
}
function fixture(c: MatchConfig, nodes: EffectNode[]) {
  const d = c.content.definitions[c.content.prints["cn:9002"]!.gameplayId]!;
  if (d.category !== "trainer") throw Error();
  d.requires = "none";
  d.effect = nodes;
  c.decks.A[1] = "cn:9002";
}
function ball(hit = true, take = false, hand = 5, check?: boolean, deck = 20) {
  const c = example();
  fixture(c, [
    { kind: "move_hand", destination: "discard", count: "all" },
    { kind: "draw_cards", count: 46 - deck - hand },
    { kind: "move_hand", destination: "discard", count: "all" },
    { kind: "draw_cards", count: hand },
  ]);
  c.decks.A[60 - deck - hand] = "cn:881";
  c.decks.A[hit ? 59 : 7] = "cn:209";
  if (check !== undefined) {
    c.rules.trainerCheck = true;
    tape(c, true, check);
  }
  tape(
    c,
    Array.from({ length: deck - Number(take) }, (_, i) => i),
  );
  return use(opening(c), "cn:9002");
}
function ledger(s: MatchState, row: number[]) {
  const p = s.players.A;
  expect([p.hand.length, p.deck.length, p.discard.length - 28, s.staging.length, 35]).toEqual(row);
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
}
function pay(s: MatchState) {
  return answer(s, { kind: "select_cards", cards: prompt(s).options.slice(0, 2).map(String) });
}
function search(s: MatchState, take = false) {
  return answer(s, { kind: "select_cards", cards: take ? [String(prompt(s).options[0])] : [] });
}
const observers = [
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;
it("M01 five conservation rows and E32 coin", () => {
  const start = ball();
  ledger(start, [5, 20, 0, 0, 35]);
  ledger(use(ball(true, false, 5, false), "cn:881"), [4, 20, 1, 0, 35]);
  const paid = pay(use(start, "cn:881"));
  ledger(paid, [2, 20, 2, 1, 35]);
  ledger(search(paid), [2, 20, 3, 0, 35]);
  const chosen = search(pay(use(ball(true, true, 5, true), "cn:881")), true);
  ledger(chosen, [3, 19, 3, 0, 35]);
  for (const o of observers)
    expect(readMatch(chosen, o, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      events: expect.arrayContaining([{ type: "cardsRevealed", seat: "A", prints: ["cn:209"] }]),
    });
  verify(chosen);
});
it("E01 rejects insufficient and duplicate cost before any RNG or mutation", () => {
  const s = ball(true, false, 2, true),
    before = clone(s);
  expect(
    advanceMatch(s, command(s, "A", trainerAction(s, "cn:881")), DEFAULT_RULE_SCRIPTS),
  ).toMatchObject({
    status: "rejected",
    state: before,
  });
  const open = use(ball(), "cn:881"),
    ref = handRefs(open, "A")[1]!;
  reject(open, { kind: "select_cards", cards: [ref, ref] });
  reject(open, { kind: "select_cards", cards: [ref] });
});
it("E02 compares every observer at every hidden boundary", () => {
  let a = ball(),
    b = ball(false);
  for (const transition of [
    (s: MatchState) => s,
    (s: MatchState) => use(s, "cn:881"),
    pay,
    search,
  ]) {
    a = transition(a);
    b = transition(b);
    for (const o of observers) {
      expect(readMatch(a, o, DEFAULT_RULE_SCRIPTS)).toEqual(readMatch(b, o, DEFAULT_RULE_SCRIPTS));
      expect(readMatch(a, o, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
    }
    expect(a.observerVersions).toEqual(b.observerVersions);
    if (a.stack[0]?.costCommitted) {
      expect(prompt(a).options).toHaveLength(1);
      expect(prompt(b).options).toHaveLength(0);
      expect(readMatch(a, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
        prompt: { candidates: expect.any(Array) },
      });
      reject(b, { kind: "select_cards", cards: [String(prompt(a).options[0])] });
    }
  }
  verify(a);
  verify(b);
});
it("recovers before and after payment and after a lost response", () => {
  const s = ball(),
    play = command(s, "A", trainerAction(s, "cn:881")),
    cost = use(s, "cn:881");
  ledger(cost, [5, 20, 0, 0, 35]);
  reject(cost, { kind: "select_cards", cards: handRefs(cost, "A").slice(0, 2) });
  const paid = pay(cold(cost)),
    resumed = cold(paid);
  expect(paid.stack[0]?.locals[0]?.paidCards).toEqual(cost.players.A.hand.slice(1, 3));
  const zero = command(paid, "A", { kind: "select_cards", cards: [] });
  const done = search(resumed);
  expect(done).toEqual(search(paid));
  for (const current of [paid, cold(done)]) {
    const retry = advanceMatch(current, play, DEFAULT_RULE_SCRIPTS);
    expect(retry.status).toBe("idempotent_replay");
    expect(retry.receipt).toEqual(cost.receipts.at(-1));
    expect(retry.state).toEqual(current);
  }
  expect(readMatch(done, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: null,
  });
  expect(advanceMatch(done, zero, DEFAULT_RULE_SCRIPTS).status).toBe("idempotent_replay");
  expect(advanceMatch(done, { ...zero, commandId: "fresh" }, DEFAULT_RULE_SCRIPTS).status).toBe(
    "rejected",
  );
  if (zero.payload.type === "decision")
    zero.payload.decision = { kind: "select_cards", cards: [String(prompt(paid).options[0])] };
  expect(advanceMatch(done, zero, DEFAULT_RULE_SCRIPTS).status).toBe("command_id_conflict");
  verify(done);
});
it("M15 rejects orphan and duplicate staging", () => {
  const s = pay(use(ball(), "cn:881"));
  s.players.A.hand.push(s.staging[0]!.card);
  s.stack = [];
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS).map((x) => x.code)).toEqual(
    expect.arrayContaining(["I02", "I06"]),
  );
});
it("E07 rotates references for a singleton deck", () => {
  const s = pay(use(ball(true, false, 5, undefined, 1), "cn:881")),
    end = search(s);
  expect(end.players.A.deckEpoch).toBe(s.players.A.deckEpoch + 1);
  expect(end.events).toContainEqual({ type: "deckShuffled", seat: "A" });
  expect(handRefs(end, "A")[0]).not.toBe(handRefs(s, "A")[0]);
  verify(end);
});

function hit(protection = "cn:9101") {
  const c = example();
  c.decks.A[0] = "cn:16275";
  fixture(c, [
    { kind: "select_target", side: "opponent", zone: "active" },
    { kind: "place_counter", count: 3 },
  ]);
  c.decks.B[0] = "cn:9100";
  if (protection) {
    c.decks.B[1] = protection;
    c.decks.B[2] = "cn:9100";
  }
  let s = target(use(opening(c, [], protection ? [1, 2] : []), "cn:9002"));
  for (let i = 0; i < 3; i++) {
    s = step(s, "A", { kind: "attach", card: handRefs(s, "A")[0]!, target: 0 });
    if (i < 2) s = step(step(s, "A", { kind: "pass" }), "B", { kind: "pass" });
  }
  return step(s, "A", { kind: "attack", attack: "E0030" });
}
const a5 = hit();
it("M13 restores a zero HP active before A6 and A7", () => {
  expect(a5.window).toBe("A5");
  expect(remainingHP(a5, a5.players.B.active!)).toBe(0);
  expect(a5.pendingPrizes).toEqual([]);
  const d: Decision = { kind: "allocate_counters", allocations: [1, 1] };
  const done = answer(cold(a5), d);
  expect(done).toEqual(answer(a5, d));
  expect(done.events.filter((e) => e.type === "damage")).toHaveLength(1);
  expect(done.events).toContainEqual({
    type: "attackDamageRecipients",
    targets: [a5.players.B.active!.id],
  });
  expect(prompt(done).kind).toBe("prize");
  expect(done.players.B.active).toBeNull();
  verify(targetPromotion(answer(done, { kind: "prize", slot: 0 })));
  const corrupted = clone(a5);
  corrupted.attackDamaged.push(corrupted.players.B.bench[0]!.id);
  expect(checkInvariants(corrupted, DEFAULT_RULE_SCRIPTS).some((x) => x.code === "I07")).toBe(true);
  const bad = clone(a5);
  bad.window = "M";
  expect(checkInvariants(bad, DEFAULT_RULE_SCRIPTS).some((x) => x.code === "I04")).toBe(true);
});
function targetPromotion(s: MatchState) {
  return answer(s, { kind: "promote", bench: 1 });
}
it.each([
  [0, 2],
  [1, 1],
  [2, 0],
])("places %i and %i without redistribution", (a, b) => {
  const done = answer(a5, { kind: "allocate_counters", allocations: [a, b] });
  expect(done.players.B.bench.map((e) => e.damageCounters)).toEqual([0, b]);
  expect(done.events.some((e) => e.type === "effectBlocked")).toBe(a > 0);
});
it.each([[0, 1], [1, 2], [-1, 3], [0.5, 1.5], [2]])(
  "rejects invalid allocation %j",
  (a, b?: number) => {
    reject(a5, { kind: "allocate_counters", allocations: b === undefined ? [a] : [a, b] });
  },
);
it("rejects B and skips empty benches without undoing A4", () => {
  reject(a5, { kind: "allocate_counters", allocations: [1, 1] }, "B");
  const s = hit("");
  expect(prompt(s).kind).toBe("prize");
  expect(s.events.find((e) => e.type === "damage")).toMatchObject({ trace: { D6: 90 } });
});
it("E09 damage protection does not prevent counters", () => {
  expect(
    answer(hit("cn:9102"), { kind: "allocate_counters", allocations: [1, 1] }).players.B.bench.map(
      (e) => e.damageCounters,
    ),
  ).toEqual([1, 1]);
});
function trainers(id: string, bench = true) {
  const c = example();
  c.decks.A[1] = id;
  c.decks.A[2] = "cn:9100";
  c.decks.A[3] = id;
  c.decks.B[2] = "cn:9103";
  return opening(c, bench ? [2] : [], [2]);
}
function next(s: MatchState) {
  return step(step(s, "A", { kind: "pass" }), "B", { kind: "pass" });
}
function playable(s: MatchState) {
  return legalActions(s, "A", DEFAULT_RULE_SCRIPTS).some((a) => a.kind === "trainer");
}
it("E25 Guzma spends supporter but skips dependent switch", () => {
  const first = trainers("cn:9003");
  expect(playable(first)).toBe(false);
  const s = next(first),
    done = target(use(s, "cn:9003"));
  expect(done.players.A.supporterUsed).toBe(true);
  expect(playable(done)).toBe(false);
  expect(done.events.some((e) => e.type === "effectBlocked")).toBe(true);
  expect(done.events.some((e) => e.type === "switched")).toBe(false);
  expect(done.players.A.discard).toHaveLength(1);
  verify(done);
});
it("E26 Rope changes chooser and targets active", () => {
  const s = trainers("cn:9004"),
    b = use(s, "cn:9004");
  expect(prompt(b).seat).toBe("B");
  const a = target(cold(b));
  expect(prompt(a).seat).toBe("A");
  const done = target(a);
  expect(done.players.B.active).toEqual({ ...s.players.B.bench[0], movedToActiveTurn: s.turn });
  expect(done.players.A.active).toEqual({ ...s.players.A.bench[0], movedToActiveTurn: s.turn });
  verify(done);
});
it("M02 stages one pair under one root and disposes both", () => {
  const c = example();
  c.decks.A[1] = "cn:551";
  c.decks.A[2] = "cn:551";
  c.decks.B[1] = "cn:9100";
  const s = use(opening(c, [], [1]), "cn:551");
  expect(s.stack).toHaveLength(1);
  expect(s.staging.map((x) => x.card)).toEqual(s.stack[0]!.sourceCards);
  expect(s.staging).toHaveLength(2);
  const done = target(cold(s));
  expect(done.players.A.discard).toEqual(s.stack[0]!.sourceCards);
  expect(done.players.B.active).toEqual({ ...s.players.B.bench[0], movedToActiveTurn: s.turn });
  expect(done.staging).toEqual([]);
  verify(done);
});
it("switch clears conditions without retreating", () => {
  expect(playable(trainers("cn:9002", false))).toBe(false);
  const s = trainers("cn:9002");
  s.players.A.active!.conditions = {
    poison: { id: "condition:p", source: "test", counters: 1 },
    burn: null,
    exclusive: {
      kind: "sleep",
      id: "condition:s",
      source: "test",
      coinsRequired: 1,
      headsRequired: 1,
    },
  };
  const done = target(use(s, "cn:9002"));
  expect(done.players.A.bench[0]!.conditions).toEqual({
    poison: null,
    burn: null,
    exclusive: null,
  });
  expect(done.players.A.active).toEqual({ ...s.players.A.bench[0], movedToActiveTurn: s.turn });
  expect(done.players.A.retreated).toBe(false);
});
it.each([0, 42])("research discards hand and clamps after %i extra draws", (count) => {
  const c = example();
  fixture(c, [{ kind: "draw_cards", count }]);
  c.decks.A[2] = "cn:9001";
  const s = next(use(opening(c), "cn:9002")),
    done = use(s, "cn:9001");
  expect(done.players.A.hand.length).toBe(Math.min(7, s.players.A.deck.length));
  expect(done.players.A.discard.length).toBe(s.players.A.hand.length + 1);
  expect(done.result).toBeNull();
  verify(done);
});
it("E20 reveals then shuffles and replaces deck references", () => {
  const c = example();
  fixture(c, [
    { kind: "search_deck", filter: "pokemon", max: 1 },
    { kind: "shuffle_deck", reveal: 1 },
    { kind: "search_deck", max: 1 },
  ]);
  tape(
    c,
    Array.from({ length: 46 }, (_, i) => 45 - i),
  );
  const s = use(opening(c), "cn:9002"),
    after = search(s);
  expect(after.events.some((e) => e.type === "cardsRevealed")).toBe(true);
  reject(after, { kind: "select_cards", cards: [prompt(s).candidates![0]!.searchRef] });
  reject(after, { kind: "select_cards", cards: [] });
  verify(search(after, true));
});
it("enforces copy limits and requires a basic", () => {
  const c = example();
  expect(validateDeck(c.decks.A.fill("cn:881", 1, 5), c.content)).toBe(true);
  expect(validateDeck(c.decks.A.fill("cn:881", 1, 6), c.content)).toBe(false);
  expect(validateDeck(c.decks.A.fill("cn:1").fill("cn:881", 0, 4), c.content)).toBe(false);
});

it("resumes nested L3 frames, ordered branches, random consumption and batches", () => {
  const c = example();
  c.decks.B[1] = "cn:9100";
  const draw: EffectNode = { kind: "draw_cards", count: 1 };
  fixture(c, [
    {
      kind: "sequence",
      nodes: [
        {
          kind: "optional",
          nodes: [
            {
              kind: "choose",
              branches: [
                [],
                [
                  {
                    kind: "choose",
                    orderAll: true,
                    branches: [
                      [{ kind: "random_branch", heads: [draw], tails: [] }],
                      [
                        {
                          kind: "conditional",
                          condition: "has_deck",
                          then: [{ kind: "sequence", repeat: 2, nodes: [draw] }],
                        },
                      ],
                    ],
                  },
                ],
              ],
            },
          ],
        },
        {
          kind: "sequence",
          nodes: [
            { kind: "sequence", forEach: "opponent", nodes: [{ kind: "place_counter", count: 1 }] },
          ],
        },
      ],
    },
  ]);
  tape(c, true);
  const start = use(opening(c, [], [1]), "cn:9002");
  reject(start, { kind: "choose_option", option: 2 });
  const option = answer(start, { kind: "choose_option", option: 1 });
  const order = answer(option, { kind: "choose_option", option: 1 });
  expect(order.stack.length).toBeGreaterThan(2);
  reject(order, { kind: "choose_order", order: [0, 0] });
  const done = answer(cold(order), { kind: "choose_order", order: [1, 0] });
  expect(done.players.A.deck.length).toBe(start.players.A.deck.length - 3);
  expect(done.players.B.bench[0]?.damageCounters).toBe(1);
  expect(done.players.B.active?.damageCounters).toBe(1);
  expect(done.stack).toEqual([]);
  verify(done);
});
it("E06 payment cannot satisfy dependent, and payment evidence is checked", () => {
  const c = example();
  fixture(c, [
    { kind: "pay_discard_cost", count: 2 },
    { kind: "dependent", step: 0, nodes: [{ kind: "draw_cards", count: 2 }] },
    { kind: "optional", nodes: [] },
  ]);
  c.content.definitions[c.content.prints["cn:9002"]!.gameplayId]!.ruleTags = ["prism_star"];
  const s = pay(use(opening(c), "cn:9002"));
  expect(s.players.A.deck).toHaveLength(46);
  const bad = clone(s);
  bad.stack[0]!.costCommitted = false;
  expect(checkInvariants(bad, DEFAULT_RULE_SCRIPTS).some((x) => x.code === "I07")).toBe(true);
  const done = answer(s, { kind: "choose_option", option: 0 });
  expect(done.players.A.lostZone).toHaveLength(1);
  verify(done);
});
it("research can discard with empty deck, and cannot start with neither resource", () => {
  for (const count of [1, 2]) {
    const c = example();
    fixture(c, [
      { kind: "draw_cards", count: 45 - count },
      { kind: "move_hand", destination: "discard", count: "all" },
      { kind: "draw_cards", count: count },
    ]);
    c.decks.A[59] = "cn:9001";
    const s = use(next(opening(c)), "cn:9002");
    expect(s.players.A.deck).toHaveLength(0);
    expect(playable(s)).toBe(count === 2);
    if (count === 2) expect(use(s, "cn:9001").result).toBeNull();
  }
});
it("public pools and unfiltered deck searches enforce their own bounds", () => {
  const c = example();
  c.decks.A[2] = "cn:9100";
  fixture(c, [
    { kind: "draw_cards", count: 45 },
    { kind: "move_hand", destination: "discard", count: "all" },
    { kind: "select_cards", zone: "bench", min: 1, max: 1 },
    { kind: "select_cards", zone: "discard", min: 1, max: 1 },
    { kind: "search_deck", max: 3 },
  ]);
  const s = use(opening(c, [2]), "cn:9002");
  const discard = search(s, true),
    deck = search(discard, true);
  expect(prompt(deck).exact).toBe(1);
  reject(deck, { kind: "select_cards", cards: [] });
  verify(search(deck, true));
});

it("binds the verification prints to their Chinese names and attack slot", () => {
  const { content } = example();
  const names = ["cn:881", "cn:9001", "cn:9002", "cn:9003", "cn:9004", "cn:551", "cn:16275"].map(
    (id) => content.definitions[content.prints[id]!.gameplayId]!.name,
  );
  expect(names).toEqual([
    "高级球",
    "博士的研究",
    "宝可梦交替",
    "古兹马",
    "离洞绳",
    "特制捕捉器",
    "振翼发",
  ]);
  expect(content.definitions[content.prints["cn:16275"]!.gameplayId]).toMatchObject({
    attacks: [{ id: "E0030", name: "飞来横祸" }],
  });
});

it("resumes a passed check without a second coin and rejects expired payment", () => {
  const cost = use(ball(true, false, 5, true), "cn:881");
  const paid = pay(cold(cost));
  expect(paid.random.cursor).toEqual(cost.random.cursor);
  expect(
    advanceMatch(
      paid,
      command(cost, "A", { kind: "select_cards", cards: [] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("command_id_conflict");
  verify(search(paid));
});
it("reveals only the chosen match with multiple eligible cards", () => {
  const c = example();
  c.decks.A[1] = "cn:881";
  c.decks.A[23] = "cn:16275";
  c.decks.A[24] = "cn:9102";
  tape(
    c,
    Array.from({ length: 45 }, (_, i) => i),
  );
  const paid = pay(use(opening(c), "cn:881"));
  expect(prompt(paid).options).toHaveLength(2);
  const done = search(paid, true);
  for (const o of observers) {
    const view = JSON.stringify(readMatch(done, o, DEFAULT_RULE_SCRIPTS));
    expect(view).toContain("16275");
    expect(view).not.toContain("9102");
    expect(view).not.toContain("searchRef");
  }
  verify(done);
});
it("skips A6 recipients on prevented D6 while A5 remains independent", () => {
  const c = example();
  c.decks.A[0] = "cn:16275";
  c.decks.B[0] = "cn:9102";
  c.decks.B[1] = "cn:9100";
  let s = opening(c, [], [1]);
  for (let i = 0; i < 3; i++) {
    s = step(s, "A", { kind: "attach", card: handRefs(s, "A")[0]!, target: 0 });
    if (i < 2) s = next(s);
  }
  const done = answer(step(s, "A", { kind: "attack", attack: "E0030" }), {
    kind: "allocate_counters",
    allocations: [2],
  });
  expect(done.events).toContainEqual({ type: "attackDamageRecipients", targets: [] });
  expect(done.players.B.bench[0]?.damageCounters).toBe(2);
  verify(done);
});

const selectActive: EffectNode = { kind: "select_target", zone: "active", side: "opponent" };
const pause: EffectNode = { kind: "optional", nodes: [] };
const counter: EffectNode = { kind: "place_counter", count: 1 };
const drawOne: EffectNode = { kind: "draw_cards", count: 1 };
function runFixture(nodes: EffectNode[], defender = "cn:209", bench = false) {
  const c = example();
  fixture(c, nodes);
  c.decks.B[0] = defender;
  if (bench) c.decks.B[1] = "cn:9100";
  return use(opening(c, [], bench ? [1] : []), "cn:9002");
}
it.each([1, 2])("batches and recovers simultaneous prizes with %i remaining", (remaining) => {
  const c = example();
  const first = 6 - remaining;
  fixture(c, [
    {
      kind: "sequence",
      repeat: first,
      nodes: [
        { kind: "select_target", side: "opponent", zone: "bench" },
        { kind: "place_counter", count: 12 },
      ],
    },
  ]);
  const sweep = c.content.definitions[c.content.prints["cn:9004"]!.gameplayId]!;
  if (sweep.category !== "trainer") throw Error();
  sweep.effect = [
    { kind: "sequence", forEach: "opponent", nodes: [{ kind: "place_counter", count: 12 }] },
  ];
  c.decks.A[2] = "cn:9004";
  c.decks.B.splice(0, 7, "cn:209", "cn:209", "cn:209", "cn:209", "cn:9100", "cn:9100", "cn:9100");
  let s = use(opening(c, [], [1, 2, 3, 4, 5]), "cn:9002");
  for (let i = 0; i < first; i++)
    s = answer(s, { kind: "select_target", target: String(prompt(s).options[i]) });
  expect(prompt(s).exact).toBe(first);
  s = answer(s, { kind: "prize", slots: Array.from({ length: first }, (_, i) => i) });
  if (remaining === 1) {
    s = step(s, "A", { kind: "pass" });
    s = step(s, "B", { kind: "play", card: handRefs(s, "B")[0]! });
    s = step(s, "B", { kind: "pass" });
  }
  const pending = use(s, "cn:9004");
  expect(pending.players.A.prizes).toEqual(s.players.A.prizes);
  expect(prompt(pending)).toMatchObject({ kind: "prize", exact: remaining });
  expect(pending.events.filter((e) => e.type === "prizeCapped")).toHaveLength(2 - remaining);
  reject(pending, { kind: "prize", slots: [5, 5] });
  if (remaining === 2) reject(pending, { kind: "prize", slot: 5 });
  const d: Decision = { kind: "prize", slots: remaining === 2 ? [5, 4] : [5] };
  const done = answer(cold(pending), d);
  expect(done).toEqual(answer(pending, d));
  expect(done.pendingPrizes).toEqual([]);
  expect(done.result?.winner).toBe("A");
  expect(done.events.filter((e) => e.type === "prize")).toHaveLength(6);
  verify(done);
});
it("rejects nested, late and attack costs at admission and sums mandatory payments before a check", () => {
  const cost: EffectNode = { kind: "pay_discard_cost", count: 4 };
  const wrappers: EffectNode[] = [
    { kind: "sequence", nodes: [cost] },
    { kind: "optional", nodes: [cost] },
    { kind: "conditional", condition: "has_hand", then: [], otherwise: [cost] },
    { kind: "dependent", step: 0, nodes: [cost] },
    { kind: "sequence", repeat: 1, nodes: [cost] },
    { kind: "sequence", forEach: "self", nodes: [cost] },
    { kind: "sequence", nodes: [cost] },
    { kind: "choose", branches: [[], [cost]] },
    { kind: "choose", orderAll: true, branches: [[cost]] },
    { kind: "random_branch", heads: [], tails: [cost] },
  ];
  for (const nodes of [...wrappers.map((x) => [x]), [drawOne, cost]]) {
    const c = example();
    fixture(c, nodes);
    expect(validateDeck(c.decks.A, c.content)).toBe(false);
  }
  const c = example();
  fixture(c, [cost, cost]);
  c.rules.trainerCheck = true;
  const s = opening(c),
    before = clone(s);
  expect(
    advanceMatch(s, command(s, "A", trainerAction(s, "cn:9002")), DEFAULT_RULE_SCRIPTS).status,
  ).toBe("rejected");
  expect(s).toEqual(before);
  const d = c.content.definitions[c.content.prints["cn:209"]!.gameplayId]!;
  if (d.category !== "pokemon") throw Error();
  d.attacks[0]!.a5Effect = [cost];
  expect(validateDeck(c.decks.A, c.content)).toBe(false);
});
it("recovers between leading payments with source still reserved", () => {
  const cost: EffectNode = { kind: "pay_discard_cost", count: 2 };
  const middle = pay(runFixture([cost, cost, pause]));
  expect(middle.staging).toHaveLength(0);
  const paid = pay(cold(middle));
  expect(paid.players.A.discard).toHaveLength(4);
  expect(paid.staging).toHaveLength(1);
  verify(paid);
});
it("clamps public selection and skips an empty pool", () => {
  const c = example("A", true);
  fixture(c, [
    { kind: "select_cards", zone: "discard", min: 2, max: 3 },
    { kind: "select_cards", zone: "bench", min: 2, max: 3 },
    pause,
  ]);
  const s = use(opening(c, [2]), "cn:9002");
  expect(s.stack[0]!.locals[0]).toMatchObject({ executed: false, actualCount: 0 });
  expect(prompt(s)).toMatchObject({ zone: "bench", min: 1, max: 1 });
  const bad = clone(s);
  prompt(bad).min = 2;
  expect(checkInvariants(bad, DEFAULT_RULE_SCRIPTS).some((e) => e.code === "I08")).toBe(true);
  verify(search(cold(s), true));
});
it.each([true, false])("checks lethal effects before M with pause %s", (paused) => {
  let s = target(
    runFixture([selectActive, { kind: "place_counter", count: 6 }, ...(paused ? [pause] : [])]),
  );
  if (paused) {
    expect(s.players.B.active?.damageCounters).toBe(6);
    expect(s.pendingPrizes).toEqual([]);
    s = answer(cold(s), { kind: "choose_option", option: 0 });
  }
  expect(s.checkpointOrigin).toBe("effect");
  expect(prompt(s).kind).toBe("prize");
  const done = answer(cold(s), { kind: "prize", slot: 0 });
  expect(done.result?.winner).toBe("A");
  verify(done);
});
it.each([
  ["cn:9103", 0, 0],
  ["cn:9103", 1, 2],
  ["cn:9100", 0, 1],
])("dependent counts substantive execution %s / %i", (id, extra, draws) => {
  const start = runFixture(
    [
      { kind: "sequence", nodes: [selectActive, counter, ...(extra ? [drawOne] : [])] },
      { kind: "dependent", step: 0, nodes: [drawOne] },
    ],
    id,
  );
  expect(target(start).players.A.deck.length).toBe(start.players.A.deck.length - draws);
});
it.each([true, false])("retains target across a nested pause, selection inside %s", (inside) => {
  const nested = (node: EffectNode): EffectNode => ({ kind: "sequence", nodes: [pause, node] });
  let s = runFixture(
    inside
      ? [{ kind: "sequence", nodes: [selectActive] }, pause, counter]
      : [selectActive, nested(counter)],
  );
  s = target(s);
  const done = answer(cold(s), { kind: "choose_option", option: 0 });
  expect(done.players.B.active?.damageCounters).toBe(1);
  verify(done);
});
it("propagates selected cards and permits a disposed source while paused", () => {
  const c = example();
  fixture(c, [
    { kind: "sequence", nodes: [{ kind: "select_cards", zone: "hand", min: 1, max: 1 }] },
    { kind: "return_pokemon", target: "source", destination: "discard" },
    pause,
  ]);
  c.content.definitions[c.content.prints["cn:9002"]!.gameplayId]!.ruleTags = ["prism_star"];
  const s = use(opening(c), "cn:9002");
  const pending = search(s, true);
  expect(pending.stack[0]!.locals[0]!.selectedCards).toEqual([s.players.A.hand[0]]);
  expect(pending.staging).toEqual([]);
  expect(pending.stack[0]!.disposedSources).toEqual([
    { card: pending.players.A.lostZone[0], destination: "lost_zone" },
  ]);
  verify(answer(cold(pending), { kind: "choose_option", option: 0 }));
});

it("keeps private branch length out of errors, opponent generation and option refs", () => {
  const start = runFixture(
    [
      { kind: "optional", nodes: [pause] },
      { kind: "switch_active", side: "opponent", target: "active", chooser: "opponent" },
    ],
    "cn:209",
    true,
  );
  const extra = answer(start, { kind: "choose_option", option: 1 });
  for (const state of [start, extra]) {
    for (const guess of [0, 1, 2, 3, 99]) {
      const input = command(state, "B", { kind: "choose_option", option: 0 });
      expect(
        advanceMatch(state, { ...input, expectedPromptGeneration: guess }, DEFAULT_RULE_SCRIPTS)
          .status,
      ).toBe("rejected");
    }
  }
  const a = answer(start, { kind: "choose_option", option: 0 }),
    b = answer(extra, { kind: "choose_option", option: 0 });
  expect(a.generation).not.toBe(b.generation);
  expect(readMatch(a, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toEqual(
    readMatch(b, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS),
  );
  expect(prompt(a)).toMatchObject({ generation: 2, options: ["B-2-1"] });
  verify(target(cold(b)));
});
it.each(["cn:9101", "cn:9103"])("uses the source to check switch protections on %s", (id) => {
  const swap: EffectNode = { kind: "switch_active", side: "opponent", target: "bench" };
  const c = example();
  c.decks.B[1] = id;
  fixture(c, [swap]);
  const d = c.content.definitions[c.content.prints["cn:209"]!.gameplayId]!;
  if (d.category !== "pokemon") throw Error();
  d.attacks[0]!.a5Effect = [swap];
  const start = opening(c, [], [1]);
  const before = start.players.B.active!.id;
  expect(target(use(start, "cn:9002")).players.B.active?.id === before).toBe(id === "cn:9103");
  const ready = next(
    step(start, "A", { kind: "attach", card: handRefs(start, "A")[1]!, target: 0 }),
  );
  const done = target(step(ready, "A", { kind: "attack", attack: "D0033" }));
  expect(done.players.B.active?.id === before).toBe(id === "cn:9101");
  verify(done);
});
it("publishes attack slot and actual damage through recovery without entity ids", () => {
  for (const s of [a5, cold(a5)])
    for (const o of [...observers, { role: "player", seat: "A" }] as const) {
      const view = readMatch(s, o, DEFAULT_RULE_SCRIPTS);
      if (view.role === "verifier") throw Error("unexpected verifier view");
      expect(view).toMatchObject({
        events: expect.arrayContaining([
          { type: "attack", seat: "A", attack: "E0030", print: "cn:16275" },
          { type: "damage", seat: "B", target: "active", D6: 90 },
        ]),
      });
      expect(view.eventTurns).toHaveLength(view.events.length);
      expect(JSON.stringify(view)).not.toContain(s.players.B.active!.id);
    }
});
it("isolates rejected and replayed response graphs", () => {
  const s = clone(a5),
    before = clone(s);
  const rejected = advanceMatch(
    s,
    command(s, "B", { kind: "allocate_counters", allocations: [1, 1] }),
    DEFAULT_RULE_SCRIPTS,
  );
  const replay = advanceMatch(s, s.inputs.at(-1)!, DEFAULT_RULE_SCRIPTS);
  expect(rejected.status).toBe("rejected");
  expect(replay.status).toBe("idempotent_replay");
  for (const response of [rejected, replay]) {
    response.state.stack[0]!.nodes.length = 0;
    response.state.players.B.active!.damageCounters = 0;
    prompt(response.state).options.pop();
    expect(s).toEqual(before);
  }
});

it("does not let a selection alone satisfy a dependent draw", () => {
  const pending = runFixture([
    { kind: "select_cards", zone: "hand", min: 1, max: 1 },
    { kind: "dependent", step: 0, nodes: [drawOne] },
  ]);
  expect(search(pending, true).players.A.deck).toEqual(pending.players.A.deck);
});
it("returns from an effect KO through promotion and victory to the same turn", () => {
  const pending = target(
    runFixture([selectActive, { kind: "place_counter", count: 6 }], "cn:209", true),
  );
  const promotion = answer(pending, { kind: "prize", slots: [3] });
  expect(prompt(promotion).kind).toBe("promote");
  const done = answer(cold(promotion), { kind: "promote", bench: 0 });
  expect(done.next).toEqual({ type: "action", seat: "A" });
  expect(done.turn).toBe(1);
  verify(done);
});
