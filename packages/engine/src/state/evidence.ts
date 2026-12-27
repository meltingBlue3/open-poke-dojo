import { readView } from "../behaviors/view.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { RuleEvent } from "../events/facts.js";
import { other, type SeatId } from "../domain/content.js";
import { definition } from "./board.js";
import type { ResolutionFrame } from "../resolution/frame.js";
import {
  canonical,
  hotState,
  type MatchHotState,
  type MatchState,
  type AdvanceInput,
} from "./model.js";
export function intent({ payload, expectedCommitVersion, expectedPromptGeneration }: AdvanceInput) {
  return canonical({ payload, expectedCommitVersion, expectedPromptGeneration });
}
// Deterministic comparison fingerprint. Trusted admission also compares full canonical material.
export function digest(value: unknown) {
  const text = canonical(value);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < text.length; i++) {
    const x = text.charCodeAt(i);
    a = Math.imul(a ^ x, 16777619);
    b = Math.imul(b, 33) ^ x;
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, "0")).join("");
}
export function stateDigest(state: MatchState | MatchHotState) {
  return digest("inputs" in state ? hotState(state) : state);
}
export function paymentEvidence(
  s: MatchState,
  frame: ResolutionFrame,
  paid: NonNullable<ResolutionFrame["locals"][number]["paidCards"]>,
  lost: boolean,
) {
  const rootVersion = Number(frame.rootActionId.slice(5));
  const start = s.receipts.find((r) => r.commitVersion === rootVersion - 1)?.eventEnd ?? 0;
  return s.events.slice(start).some((e, index, events) => {
    if (
      (e.type !== "cardsDiscarded" && e.type !== "cardsLost") ||
      !e.fromHand ||
      e.seat !== frame.controller ||
      (lost && e.type !== "cardsLost")
    )
      return false;
    const next = events[index + 1];
    const cards =
      e.cards.length < paid.length &&
      e.type === "cardsDiscarded" &&
      next?.type === "cardsLost" &&
      next.seat === e.seat &&
      !next.fromHand
        ? [...e.cards, ...next.cards]
        : e.cards;
    return cards.length === paid.length && paid.every((card) => cards.includes(card));
  });
}
function handEventCount(s: MatchState, seat: SeatId) {
  return s.events.filter(
    (e) =>
      "seat" in e &&
      e.seat === seat &&
      (e.type === "handPlayed" ||
        e.type === "handDeckTopSwapped" ||
        e.type === "handCardInserted" ||
        e.type === "handCardTop" ||
        e.type === "handCardBottom" ||
        e.type === "handCardsReturned" ||
        e.type === "handCardsBenched" ||
        e.type === "attach" ||
        e.type === "trainerUsed" ||
        (e.type === "trainerCheck" && !e.passed) ||
        ((e.type === "cardsDiscarded" || e.type === "cardsLost") && e.fromHand)),
  ).length;
}
function placementCount(s: MatchState, seat: SeatId) {
  return s.inputs.filter(
    (i) =>
      i.actorSeat === seat &&
      i.payload.type === "decision" &&
      ["placement", "supplement"].includes(i.payload.decision.kind) &&
      !(i.payload.decision.kind === "placement" && !i.payload.decision.active) &&
      !(s.next.type === "decision" && s.next.group.sealed[seat]?.kind === "placement"),
  ).length;
}
export function referenceEpochValid(s: MatchState, seat: SeatId) {
  const p = s.players[seat];
  const shuffled = s.random.records.filter((r) => r.purpose === "shuffle-" + seat).length;
  const moved = s.events.filter(
    (e) =>
      (e.type === "attachmentDeckTop" ||
        e.type === "prizeDeckTopSwapped" ||
        e.type === "deckSubsetShuffled" ||
        e.type === "deckTopReordered") &&
      e.seat === seat,
  ).length;
  const handShuffled = s.random.records.filter((r) => r.purpose === "shuffle-hand-" + seat).length;
  return (
    Number.isSafeInteger(p.epoch) &&
    p.epoch >= 0 &&
    p.deckEpoch === shuffled + moved &&
    p.epoch === shuffled + handShuffled + handEventCount(s, seat) + placementCount(s, seat)
  );
}
export function blindPrizeExchangeValid(
  s: MatchState,
  seat: SeatId,
  assigned: CardInstanceId[],
  emptied: Set<number>,
  faceUp: Set<number>,
  { slot, old, incoming }: Extract<RuleEvent, { type: "prizeDeckTopSwapped" }>,
) {
  return (
    assigned[slot] === old &&
    !emptied.has(slot) &&
    !faceUp.has(slot) &&
    s.instances[incoming]?.owner === seat &&
    !assigned.some((id, i) => id === incoming && !emptied.has(i))
  );
}
export type InvariantCheck = (code: string, ok: unknown, detail: string) => void;
function expectedClockLength(s: MatchState, window: MatchState["window"] | undefined) {
  if (!s.turn) return 0;
  const complete =
    window === "C" &&
    s.checkpointOrigin === "checkup" &&
    ["K", "H", "C", "ended"].includes(s.window);
  const ended = window === "Z" && s.checkpointOrigin === "end_turn";
  return 4 * s.turn - (complete ? 0 : ended ? 1 : 2);
}
export function checkTurnHistory(s: MatchState, check: InvariantCheck) {
  const { events } = s,
    task = s.progress.task;
  const windows = events.filter((e) => e.type === "window");
  // I04 permits transient zero HP. I06 independently verifies the path to A7.
  if (["A4", "A5", "A6"].includes(s.window))
    check(
      "I06",
      windows.at(-1)?.window === s.window &&
        (s.window !== "A5" || s.stack[0]?.returnTarget === "A6"),
      "attack continuation",
    );
  const turns = windows.filter((e) => e.window === "T0");
  // Every new T0 after the opening must follow a completed checkup checkpoint.
  const checkups = windows.filter((w) => w.window === "C");
  const index = new Map(windows.map((event, i) => [event, i]));
  const checkedTurns = windows.every(
    (w, i) =>
      w.window !== "T0" ||
      w.turn === 1 ||
      (windows[i - 1]?.window === "V" &&
        windows[i - 1]?.turn === w.turn - 1 &&
        checkups[w.turn - 2]?.turn === w.turn - 1),
  );
  const clock = windows.filter((e) => ["T0", "T1", "Z", "C"].includes(e.window));
  const validClock =
    checkedTurns &&
    turns.length === s.turn &&
    clock.length === expectedClockLength(s, clock.at(-1)?.window) &&
    clock.every(
      (e, i) =>
        e.window === ["T0", "T1", "Z", "C"][i % 4] &&
        e.turn === Math.floor(i / 4) + 1 &&
        (e.window === "C"
          ? e.seat === null &&
            e.previousSeat === turns[e.turn - 1]?.seat &&
            e.nextSeat === (turns[e.turn]?.seat ?? s.extraTurnQueue[0] ?? other(e.previousSeat)) &&
            (windows[index.get(e)! + 1]?.window === "K" ||
              (task?.kind === "checkup" && e.turn === s.turn))
          : e.seat === turns[e.turn - 1]?.seat),
    ) &&
    turns.every((e, i) => e.seat === (i ? checkups[i - 1]?.nextSeat : s.first)) &&
    (!s.turn || turns.at(-1)?.seat === s.current);
  check("I05", validClock, "turn chain");
  return turns;
}
type PrizeHistory = {
  assigned: CardInstanceId[];
  emptied: Set<number>;
  faceUp: Set<number>;
  shuffles: number[];
  lastTrainer?: CardInstanceId[];
};
function applyPrizeEvents(
  s: MatchState,
  check: InvariantCheck,
  a: SeatId,
  history: PrizeHistory,
  event: RuleEvent,
) {
  const { assigned, emptied, faceUp } = history;
  if (event.type === "prizeFaceUp") {
    const available =
      assigned[event.slot] === event.card && !emptied.has(event.slot) && !faceUp.has(event.slot);
    check("I07", available, "newly exposed Prize");
    faceUp.add(event.slot);
  }
  if (event.type === "prize" || event.type === "prizeDiscarded") {
    faceUp.delete(event.slot);
    check("I07", assigned[event.slot] === event.card && !emptied.has(event.slot), "taken Prize");
    emptied.add(event.slot);
  }
  if (event.type === "prizeSwap") {
    [assigned[event.i], assigned[event.j]] = [assigned[event.j]!, assigned[event.i]!];
    const left = faceUp.has(event.i),
      right = faceUp.has(event.j);
    faceUp.delete(event.i);
    faceUp.delete(event.j);
    if (left) faceUp.add(event.j);
    if (right) faceUp.add(event.i);
  }
  if (event.type === "prizeDeckTopSwapped") {
    const { slot, incoming } = event;
    const validExchange = blindPrizeExchangeValid(s, a, assigned, emptied, faceUp, event);
    check("I07", validExchange, "blind Prize exchange evidence");
    assigned[slot] = incoming;
  }
}
function publicSelectionAllowed(s: MatchState, source: CardInstanceId, card: CardInstanceId) {
  if (!s.instances[source] || !s.instances[card]) return false;
  const printed = definition(s, source);
  const node = printed.category === "trainer" && printed.effect.at(-1);
  return (
    node &&
    node.kind === "behavior" &&
    node.params?.consumeSource === true &&
    !!s.behaviors?.get(node.id)?.acceptsCard?.(readView(definition(s, card)))
  );
}
function applyPrizeShuffle(
  s: MatchState,
  check: InvariantCheck,
  a: SeatId,
  history: PrizeHistory,
  event: Extract<RuleEvent, { type: "prizesShuffled" }>,
  index: number,
) {
  const { assigned, emptied, faceUp, shuffles } = history,
    { events } = s;
  faceUp.clear();
  const { slots, exchange, randomIndex } = event;
  const order = s.random.records[randomIndex]?.result;
  const available = assigned.flatMap((_, i) => (emptied.has(i) ? [] : [i]));
  const matchesSlots =
    shuffles.pop() === randomIndex &&
    Array.isArray(order) &&
    order.length === available.length &&
    canonical(slots) === canonical(available);
  check("I07", matchesSlots, "Prize shuffle evidence");
  if (exchange) {
    const { slot, source, card } = exchange;
    const reveal = events[index - 1];
    const played = history.lastTrainer;
    const verified =
      available.includes(slot) &&
      assigned[slot] === card &&
      publicSelectionAllowed(s, source, card) &&
      reveal?.type === "cardsRevealed" &&
      reveal.seat === a &&
      reveal.cards.length === 1 &&
      reveal.cards[0] === card &&
      played?.length === 1 &&
      played[0] === source;
    check("I07", verified, "Prize exchange evidence");
    assigned[slot] = source;
  }
  const cards = available.map((i) => assigned[i]!);
  if (Array.isArray(order))
    available.forEach((slot, i) => {
      assigned[slot] = cards[order[i]!]!;
    });
}
function checkPrizeReset(
  s: MatchState,
  check: InvariantCheck,
  a: SeatId,
  assigned: CardInstanceId[],
) {
  const task = s.progress.task,
    p = s.players[a];
  const reset = s.progress.reset?.seat === a ? s.progress.reset : null;
  if (reset)
    check(
      "I30",
      task?.kind === "effect" &&
        reset.cards.length === 6 &&
        reset.cards.every((id, i) => id === assigned[i]) &&
        p.prizes.every((x) => !x.card),
      "reset occupancy",
    );
  return reset;
}
export function checkPrizeHistory(s: MatchState, check: InvariantCheck, a: SeatId) {
  const { events } = s,
    p = s.players[a];
  const taken = events.filter((e) => e.type === "prize").filter((e) => e.seat === a);
  const placed = events.filter((e) => e.type === "prizesPlaced").filter((e) => e.seat === a);
  const assigned = [...(placed[0]?.cards ?? [])];
  const emptied = new Set<number>();
  const faceUp = new Set<number>();
  const shuffles = s.random.records.flatMap((r, i) =>
    r.purpose === "shuffle-prizes-" + a ? [i] : [],
  );
  const history: PrizeHistory = { assigned, emptied, faceUp, shuffles: shuffles.reverse() };
  for (const [index, event] of events.entries()) {
    if (!("seat" in event) || event.seat !== a) continue;
    if (event.type === "trainerUsed") history.lastTrainer = event.cards;
    if (event.type === "prizesShuffled") applyPrizeShuffle(s, check, a, history, event, index);
    else applyPrizeEvents(s, check, a, history, event);
  }
  check("I07", !shuffles.length, "unaccounted Prize shuffle");
  const reset = checkPrizeReset(s, check, a, assigned);
  const validPrizes =
    placed.length === Number(!!p.prizes.length) &&
    assigned.length === p.prizes.length &&
    new Set(assigned.filter((_, i) => !emptied.has(i))).size === assigned.length - emptied.size &&
    new Set(placed[0]?.cards).size === assigned.length &&
    assigned.every((id) => s.instances[id]?.owner === a) &&
    taken.every((e) => assigned[e.slot] === e.card) &&
    p.prizes.every((x, i) => x.card === null || assigned[i] === x.card);
  check("I07", validPrizes, "prize instances");
  const historyMatches =
    p.prizes.length === (s.turn || p.active ? 6 : 0) &&
    p.prizes.every(
      (x, i) =>
        x.slot === i && faceUp.has(i) === !!x.faceUp && emptied.has(i) === (!x.card && !reset),
    );
  check("I07", historyMatches, a + " prize history");
}
