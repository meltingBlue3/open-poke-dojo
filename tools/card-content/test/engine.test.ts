import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  replayMatch,
  readMatch,
  restoreMatch,
  type MatchState,
  type MatchConfig,
} from "@open-poke-dojo/engine";
import { act, answer, hand, input, open, permutation, submit } from "./match.js";
import { readPackage, sha256 } from "../src/index.js";

const candidate = readPackage(
  readFileSync(new URL("../../../content/packages/sample-1.json", import.meta.url)),
  sha256,
);
const deck = () => ["cn:209", ...Array<string>(59).fill("cn:1")];
function config(A = deck(), extra: (number[] | boolean)[] = []): MatchConfig {
  const { content, rules } = candidate.profiles.standard!;
  return {
    matchId: "isolated-profile",
    decks: { A, B: deck() },
    rules,
    content,
    random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation(), ...extra] },
  };
}
test("CP24 the compiled 209 + 1 finish in six turns, five attacks and two attachments", () => {
  const cfg = config();
  let s = open(cfg);
  expect(s.manifest.cardSetVersion).toBe(candidate.version);
  expect(Object.keys(s.instances)).toHaveLength(120);
  for (let turn = 1; turn <= 6; turn++) {
    if (turn <= 2) s = act(s, { kind: "attach", card: hand(s, s.current, "cn:1"), target: 0 });
    s = act(s, turn === 1 ? { kind: "pass" } : { kind: "attack", attack: "slot.bite" });
    expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  }
  expect(s.events.filter((e) => e.type === "damage").map((e) => [e.trace.D6, e.remaining])).toEqual(
    [
      [20, 40],
      [20, 40],
      [20, 20],
      [20, 20],
      [20, 0],
    ],
  );
  expect(s.events.filter((e) => e.type === "attach")).toHaveLength(2);
  expect(s.events.filter((e) => e.type === "window" && e.window === "A7")).toHaveLength(5);
  expect(s.events.findLastIndex((e) => e.type === "window" && e.window === "A7")).toBeLessThan(
    s.events.findIndex((e) => e.type === "knockout"),
  );
  s = answer(s, "B", { kind: "prize", slot: 0 });
  expect(s.result?.winner).toBe("B");
  expect(
    [s.players.A, s.players.B].map((p) => [
      p.deck.length,
      p.hand.length,
      p.prizes.filter((p) => p.card).length,
      p.discard.length,
      p.active?.attachments.length ?? 0,
    ]),
  ).toEqual([
    [44, 8, 6, 2, 0],
    [44, 9, 5, 0, 1],
  ]);
  expect(replayMatch(cfg, s.inputs, s, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
});

const observers = [
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;
function ownPrompt(s: MatchState) {
  const view = readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS);
  if (!("prompt" in view) || view.prompt?.kind !== "select_cards")
    throw Error("expected private card selection");
  return view.prompt;
}
function ball(
  inputOptions: { hit?: boolean; take?: boolean; check?: boolean; short?: boolean } = {},
) {
  const { hit = true, take = false, check, short = false } = inputOptions;
  const cards = deck();
  cards[1] = "cn:209";
  cards[2] = "cn:881";
  cards[hit ? 59 : 7] = "cn:209";
  if (short) cards[3] = "cn:881";
  const cfg = config(cards, [
    ...(short ? [true, permutation(20)] : []),
    ...(check !== undefined ? [check] : []),
    permutation(take ? 19 : 20),
  ]);
  if (check !== undefined || short) cfg.rules = { ...cfg.rules, trainerCheck: true };
  // Reach the hand-calculated boundary through legal actions with just these
  // three prints. Attach each turn instead of editing the deck or the state.
  let s = open(cfg, { A: [1] });
  for (let turn = 1; turn <= 27; turn++) {
    s = act(s, { kind: "attach", card: hand(s, "A", "cn:1"), target: 0 });
    if (turn < 27) s = act(act(s, { kind: "pass" }), { kind: "pass" });
  }
  expect([s.players.A.hand.length, s.players.A.deck.length]).toEqual([5, 20]);
  if (short) {
    const cost = submit(s, play(s));
    const refs = ownPrompt(cost)
      .options.map(String)
      .filter((ref) => ref !== hand(cost, "A", "cn:881"));
    const paid = answer(cost, "A", { kind: "select_cards", cards: refs.slice(-2) });
    s = answer(paid, "A", { kind: "select_cards", cards: [] });
  }
  return { s, cfg };
}
function play(s: MatchState) {
  return input(s, "A", {
    type: "action",
    action: { kind: "trainer", cards: [hand(s, "A", "cn:881")] },
  });
}
function pay(s: MatchState) {
  return answer(s, "A", {
    kind: "select_cards",
    cards: ownPrompt(s).options.slice(0, 2).map(String),
  });
}
function ledger(s: MatchState) {
  const p = s.players.A;
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  return [
    p.hand.length,
    p.deck.length,
    p.discard.length,
    s.staging.length,
    p.prizes.length + p.bench.length + 1 + p.active!.attachments.length,
  ];
}
test.each([false, true])(
  "CP20–21 paid private search survives lost responses and replays once (take %s)",
  (take) => {
    const { cfg, s } = ball({ take });
    const declaration = play(s);
    const cost = submit(s, declaration);
    const paid = pay(cost);
    expect(ledger(paid)).toEqual([2, 20, 2, 1, 35]);
    const frame = paid.stack.at(-1)!;
    expect(frame.locals[0]!.paidCards).toHaveLength(2);
    const paying = cost.stack.at(-1)!;
    expect(paying.nodes[paying.stepIndex]?.kind).toBe("pay_discard_cost");
    expect(frame.nodes[frame.stepIndex]?.kind).toBe("search_deck");
    for (const changed of [
      { ...paid, stack: [{ ...frame, nodes: [...frame.nodes].reverse() }] },
      { ...paid, stack: [{ ...frame, sourceCards: [] }] },
      { ...paid, stack: [{ ...frame, sourceCards: [paid.players.A.hand[0]!] }] },
      { ...paid, staging: [] },
      { ...paid, manifest: { ...paid.manifest, cardSetVersion: "different" } },
    ])
      expect(restoreMatch(changed, cfg, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
    const restored = restoreMatch(JSON.parse(JSON.stringify(paid)), cfg, DEFAULT_RULE_SCRIPTS);
    if (restored.status !== "restored") throw Error("failed recovery");
    expect(ownPrompt(restored.state)).toEqual(ownPrompt(paid));
    expect(advanceMatch(restored.state, declaration, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      status: "idempotent_replay",
      events: [],
      state: paid,
    });
    const prompt = ownPrompt(paid);
    const choice = input(paid, "A", {
      type: "decision",
      decision: { kind: "select_cards", cards: take ? [String(prompt.options[0])] : [] },
    });
    expect(advanceMatch(paid, { ...choice, actorSeat: "B" }, DEFAULT_RULE_SCRIPTS).status).toBe(
      "rejected",
    );
    const done = submit(restored.state, choice);
    expect(ledger(done)).toEqual(take ? [3, 19, 3, 0, 35] : [2, 20, 3, 0, 35]);
    expect(done.players.A.deckEpoch).toBe(paid.players.A.deckEpoch + 1);
    expect(done.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(1);
    for (const o of observers) {
      const view = readMatch(done, o, DEFAULT_RULE_SCRIPTS);
      if (!("events" in view)) throw Error("Expected observer projection");
      const events = view.events.filter((e) => e.type === "cardsRevealed");
      expect(events).toEqual(
        take ? [{ type: "cardsRevealed", seat: "A", prints: ["cn:209"] }] : [],
      );
    }
    expect(advanceMatch(done, choice, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      status: "idempotent_replay",
      events: [],
      state: done,
    });
    expect(replayMatch(cfg, done.inputs, done, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
    expect(restoreMatch(done, cfg, DEFAULT_RULE_SCRIPTS).status).toBe("restored");
  },
);

test("CP19 a second item with only one other card is rejected before any check or payment", () => {
  const { s } = ball({ short: true });
  expect(s.players.A.hand).toHaveLength(2);
  const before = structuredClone(s);
  expect(advanceMatch(s, play(s), DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "rejected",
    events: [],
    state: before,
  });
});
test("CP22 zero-choice with or without a target is indistinguishable outside A", () => {
  const prepare = (hit: boolean) => {
    const { s } = ball({ hit }),
      cost = submit(s, play(s)),
      paid = pay(cost);
    expect(ownPrompt(paid).options.length).toBe(Number(hit));
    const done = answer(paid, "A", { kind: "select_cards", cards: [] });
    return [s, cost, paid, done];
  };
  const hit = prepare(true),
    miss = prepare(false);
  for (const [index, state] of hit.entries())
    for (const observer of observers) {
      const view = readMatch(state, observer, DEFAULT_RULE_SCRIPTS);
      expect(view).toEqual(readMatch(miss[index]!, observer, DEFAULT_RULE_SCRIPTS));
      expect(view).toMatchObject({ prompt: null });
    }
});
test("CP23 external check failure disposes only the item, before normal payment", () => {
  const failed = ball({ check: false }).s;
  const f = submit(failed, play(failed));
  expect(ledger(f)).toEqual([4, 20, 1, 0, 35]);
  expect(f.stack).toHaveLength(0);
  expect(f.next.type).toBe("action");
  const passed = ball({ check: true }).s;
  const cost = submit(passed, play(passed));
  expect(ledger(cost)).toEqual([5, 20, 0, 0, 35]);
  expect(ledger(pay(cost))).toEqual([2, 20, 2, 1, 35]);
});
