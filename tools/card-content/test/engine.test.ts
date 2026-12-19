import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  locateNativeStep,
  materializeVerificationBundle,
  parseCandidate,
} from "@open-poke-dojo/cards";
import {
  advanceMatch,
  createMatch,
  checkInvariants,
  handRefs,
  replayMatch,
  readMatch,
  restoreMatch,
  type AdvanceInput,
  type MatchState,
  type MatchConfig,
  type SeatId,
  type Decision,
  type Action,
} from "@open-poke-dojo/engine";
import { freezeCandidate, sha256 } from "../src/index.js";

const files = freezeCandidate({
  authoring: readFileSync(new URL("../examples/authoring.json", import.meta.url)),
  source: {
    kind: "fixture",
    bytes: readFileSync(new URL("../examples/source.json", import.meta.url)),
  },
});
const candidate = parseCandidate(files, sha256);
const permutation = (n = 60) => Array.from({ length: n }, (_, i) => i);
const deck = () => [209, ...Array<number>(59).fill(1)];
function config(A = deck(), extra: (number[] | boolean)[] = []): MatchConfig {
  const { content, rules } = materializeVerificationBundle(files, sha256);
  return {
    matchId: "isolated-profile",
    decks: { A, B: deck() },
    rules,
    content,
    random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation(), ...extra] },
  };
}
type PlayerInput = Exclude<AdvanceInput, { actorSeat: "system" }>;
function input(s: MatchState, actorSeat: SeatId, payload: PlayerInput["payload"]): PlayerInput {
  const base = { actorSeat, commandId: "v1-" + s.commitVersion };
  return payload.type === "decision"
    ? { ...base, payload, expectedPromptGeneration: s.observerPromptSeq[actorSeat] }
    : { ...base, payload, expectedCommitVersion: s.commitVersion };
}
function submit(s: MatchState, i: AdvanceInput) {
  const result = advanceMatch(s, i);
  if (result.status !== "candidate") throw Error("commit " + s.commitVersion + " " + result.status);
  return result.state;
}
function act(s: MatchState, action: Action) {
  return submit(s, input(s, s.current, { type: "action", action }));
}
function answer(s: MatchState, seat: SeatId, decision: Decision) {
  return submit(s, input(s, seat, { type: "decision", decision }));
}
function open(cfg: MatchConfig, bench = false) {
  let s = createMatch(cfg).state;
  s = answer(s, "A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const) {
    const refs = handRefs(s, seat);
    s = answer(s, seat, {
      kind: "placement",
      active: refs[0]!,
      bench: bench && seat === "A" ? [refs[1]!] : [],
    });
  }
  return s;
}
function hand(s: MatchState, seat: SeatId, id: number) {
  const index = s.players[seat].hand.findIndex((c) => s.instances[c]?.printId === id);
  return handRefs(s, seat)[index]!;
}

test("CP24 the compiled 209 + 1 finish in six turns, five attacks and two attachments", () => {
  const cfg = config();
  let s = open(cfg);
  expect(s.manifest.cardSetVersion).toBe(candidate.header.candidateDigest);
  expect(Object.keys(s.instances)).toHaveLength(120);
  for (let turn = 1; turn <= 6; turn++) {
    if (turn <= 2) s = act(s, { kind: "attach", card: hand(s, s.current, 1), target: 0 });
    s = act(s, turn === 1 ? { kind: "pass" } : { kind: "attack", attack: "slot.bite" });
    expect(checkInvariants(s)).toEqual([]);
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
  expect(replayMatch(cfg, s.inputs, s).status).toBe("verified");
});

const observers = [
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;
function ownPrompt(s: MatchState) {
  const view = readMatch(s, { role: "player", seat: "A" });
  if (!("prompt" in view) || view.prompt?.kind !== "select_cards")
    throw Error("expected private card selection");
  return view.prompt;
}
function ball(
  inputOptions: { hit?: boolean; take?: boolean; check?: boolean; short?: boolean } = {},
) {
  const { hit = true, take = false, check, short = false } = inputOptions;
  const cards = deck();
  cards[1] = 209;
  cards[2] = 881;
  cards[hit ? 59 : 7] = 209;
  if (short) cards[3] = 881;
  const cfg = config(cards, [
    ...(short ? [true, permutation(20)] : []),
    ...(check !== undefined ? [check] : []),
    permutation(take ? 19 : 20),
  ]);
  if (check !== undefined || short) cfg.rules = { ...cfg.rules, trainerCheck: true };
  // Reach the hand-calculated boundary through legal actions with just these
  // three prints. Attach each turn instead of editing the deck or the state.
  let s = open(cfg, true);
  for (let turn = 1; turn <= 27; turn++) {
    s = act(s, { kind: "attach", card: hand(s, "A", 1), target: 0 });
    if (turn < 27) s = act(act(s, { kind: "pass" }), { kind: "pass" });
  }
  expect([s.players.A.hand.length, s.players.A.deck.length]).toEqual([5, 20]);
  if (short) {
    const cost = submit(s, play(s));
    const refs = ownPrompt(cost)
      .options.map(String)
      .filter((ref) => ref !== hand(cost, "A", 881));
    const paid = answer(cost, "A", { kind: "select_cards", cards: refs.slice(-2) });
    s = answer(paid, "A", { kind: "select_cards", cards: [] });
  }
  return { s, cfg };
}
function play(s: MatchState) {
  return input(s, "A", { type: "action", action: { kind: "trainer", cards: [hand(s, "A", 881)] } });
}
function pay(s: MatchState) {
  return answer(s, "A", {
    kind: "select_cards",
    cards: ownPrompt(s).options.slice(0, 2).map(String),
  });
}
function ledger(s: MatchState) {
  const p = s.players.A;
  expect(checkInvariants(s)).toEqual([]);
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
    expect(locateNativeStep(candidate, cost).stepId).toBe("pay");
    expect(locateNativeStep(candidate, paid)).toMatchObject({
      stepId: "search",
      slotRevision: "1",
      callSiteId: "native.search",
      definitionRevision: "1",
      slotKey: "881:T:1",
      memberId: "T0297.2",
    });
    for (const changed of [
      { ...paid, stack: [{ ...frame, nodes: [...frame.nodes].reverse() }] },
      { ...paid, stack: [{ ...frame, sourceCards: [] }] },
      { ...paid, stack: [{ ...frame, sourceCards: [paid.players.A.hand[0]!] }] },
      { ...paid, staging: [] },
      { ...paid, manifest: { ...paid.manifest, cardSetVersion: "different" } },
    ])
      expect(() => locateNativeStep(candidate, changed)).toThrow();
    const restored = restoreMatch(JSON.parse(JSON.stringify(paid)), cfg);
    if (restored.status !== "restored") throw Error("failed recovery");
    expect(ownPrompt(restored.state)).toEqual(ownPrompt(paid));
    expect(advanceMatch(restored.state, declaration)).toMatchObject({
      status: "idempotent_replay",
      events: [],
      state: paid,
    });
    const prompt = ownPrompt(paid);
    const choice = input(paid, "A", {
      type: "decision",
      decision: { kind: "select_cards", cards: take ? [String(prompt.options[0])] : [] },
    });
    expect(advanceMatch(paid, { ...choice, actorSeat: "B" }).status).toBe("rejected");
    const done = submit(restored.state, choice);
    expect(ledger(done)).toEqual(take ? [3, 19, 3, 0, 35] : [2, 20, 3, 0, 35]);
    expect(done.players.A.deckEpoch).toBe(paid.players.A.deckEpoch + 1);
    expect(done.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(1);
    for (const o of observers) {
      const view = readMatch(done, o);
      if (!("events" in view)) throw Error("Expected observer projection");
      const events = view.events.filter((e) => e.type === "cardsRevealed");
      expect(events).toEqual(take ? [{ type: "cardsRevealed", seat: "A", prints: [209] }] : []);
    }
    expect(advanceMatch(done, choice)).toMatchObject({
      status: "idempotent_replay",
      events: [],
      state: done,
    });
    expect(replayMatch(cfg, done.inputs, done).status).toBe("verified");
    expect(restoreMatch(done, cfg).status).toBe("restored");
  },
);

test("CP19 a second item with only one other card is rejected before any check or payment", () => {
  const { s } = ball({ short: true });
  expect(s.players.A.hand).toHaveLength(2);
  const before = structuredClone(s);
  expect(advanceMatch(s, play(s))).toMatchObject({ status: "rejected", events: [], state: before });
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
      const view = readMatch(state, observer);
      expect(view).toEqual(readMatch(miss[index]!, observer));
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
