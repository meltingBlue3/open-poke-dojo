import { matchesFilter } from "../choices/filters.js";
import type * as Model from "../state/model.js";
import * as evidence from "../state/evidence.js";
import type { InvariantCheck } from "../state/evidence.js";
import { overflows } from "../modifiers/index.js";
import { isHandCost, seats, other, validateDeck, type SeatId } from "../domain/content.js";
import { victory } from "../checkpoints/victory.js";
import { instanceId, manifest } from "../effects/mutate.js";
import { canonical, type Position } from "../state/model.js";
import { board, definition, remainingHP } from "../state/queries.js";
import { consume, initialRandom } from "../random/index.js";
import { project, observerKeys, roleFor } from "../visibility/projector.js";
import { checkHistory } from "./history.js";
import { checkStrike, checkAttackHistory } from "./attack.js";
import { checkConditions } from "./conditions.js";
import { checkObligations, checkFrameTasks } from "./obligations.js";
import * as responses from "./damage-response.js";
import { isDeferred } from "../triggers/queue.js";
function validLayer(s: Position, l: Model.FormLayer) {
  if (l.cards[0] !== l.card) return false;
  const d = definition(s, l.card);
  if (d.category !== "pokemon" || d.stage !== "vunion") return l.cards.length === 1;
  return (
    l.cards.length === 4 &&
    l.cards.every((card, i) => {
      const part = definition(s, card);
      return (
        part.category === "pokemon" &&
        part.vunionGroup === d.vunionGroup &&
        part.vunionPart === i + 1
      );
    })
  );
}
function validAttachment(s: Position, x: Model.AttachmentRecord) {
  const d = definition(s, x.card);
  return (
    x.role ===
    (d.asAttachment ??
      (d.category === "energy"
        ? d.basic
          ? "basic_energy"
          : "special_energy"
        : d.category === "trainer" && d.subtype === "pokemon_tool"
          ? "pokemon_tool"
          : null))
  );
}
export interface Violation {
  code: string;
  detail: string;
}
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
function checkOpening(s: Model.MatchState, check: InvariantCheck) {
  const { config: c, events } = s;
  const validOpening =
    c.matchId &&
    canonical(s.manifest) === canonical(manifest(c)) &&
    Object.values(s.manifest).every(Boolean) &&
    Object.keys(s.instances).length === 120 &&
    Object.keys(s.players).length === 2 &&
    c.rules.deckSize === 60 &&
    c.rules.prizeCount === 6 &&
    c.rules.benchSize === 5 &&
    c.rules.copyLimit === 4;
  check("I01", validOpening, "opening manifest");
  const choice = events[1];
  const matchesOrder =
    choice?.type === "choice" &&
    choice.choiceHolder === s.choiceHolder &&
    s.choiceHolder === (s.random.records[0]?.result ? "A" : "B");
  check("I01", matchesOrder, "choice holder");
}
function checkPending(s: Position, check: InvariantCheck) {
  const task = s.progress.task;
  const triggersReserved =
    !s.triggers.some((t) => !isDeferred(t)) ||
    task?.kind === "batch" ||
    s.progress.interrupted?.kind === "batch";
  check("I06", triggersReserved, "unprocessed triggers");
  check(
    "I06",
    s.triggers
      .filter((t) => t.type === "moved_active")
      .every(
        (t) =>
          s.next.type !== "action" &&
          s.instances[t.card]?.owner === s.current &&
          t.originZone === "bench" &&
          t.targetSlot === "active",
      ),
    "deferred movement triggers",
  );
  check("I07", !s.stack.length || !s.pendingPrizes.length, "premature prize");
  const pendingResponse =
    !s.attackDamaged.length ||
    (s.window === "A5" &&
      s.stack.length > 0 &&
      s.attackDamaged.every((id) => board(s.players[other(s.current)]).some((e) => e.id === id)));
  check("I06", pendingResponse, "attack response");
}
function checkPayments(s: Model.MatchState, check: InvariantCheck) {
  for (const frame of s.stack) {
    const payments = frame.locals.flatMap((x) => x.paidCards ?? []);
    const paidOnce =
      new Set(payments).size === payments.length && frame.costCommitted === payments.length > 0;
    check("I07", paidOnce, "cost commitment");
    for (const [index, cost] of frame.nodes.slice(0, frame.stepIndex).entries()) {
      if (!isHandCost(cost)) continue;
      const paid = frame.locals[index]?.paidCards ?? [];
      const validPayment =
        frame.costCommitted &&
        paid.length === cost.count &&
        new Set(paid).size === paid.length &&
        paid.every(
          (card) =>
            (!cost.filter ||
              matchesFilter(definition(s, card), cost.filter, s.config.rules.toolsAreItems)) &&
            !frame.sourceCards.includes(card),
        ) &&
        evidence.paymentEvidence(s, frame, paid, cost.destination === "lost_zone");
      check("I07", validPayment, "payment evidence");
    }
  }
}
function checkObserverGenerations(s: Model.MatchState, check: InvariantCheck) {
  const { next } = s;
  for (const a of seats) {
    const issued =
      s.inputs.filter((i) => i.payload.type === "decision" && i.actorSeat === a).length +
      Number(
        next.type === "decision" &&
          next.group.prompts.some((p) => p.seat === a) &&
          !next.group.sealed[a],
      );
    check("I08", s.observerPromptSeq[a] === issued, "seat prompt generation");
  }
}
function checkRoster(s: Model.MatchState, check: InvariantCheck, a: SeatId) {
  const c = s.config,
    deck = c.decks[a];
  const validRoster =
    validateDeck(deck, c.content, c.rules) &&
    deck.every((printId, i) => {
      const id = instanceId(a, i);
      return canonical(s.instances[id]) === canonical({ id, owner: a, printId });
    });
  check("I01", validRoster, a + " roster");
}
function checkHost(
  s: Position,
  check: InvariantCheck,
  a: SeatId,
  e: Model.InPlayEntityRecord,
  all: Set<string>,
) {
  const ids = [e.id, ...e.layers.map((l) => l.id), ...e.attachments.map((x) => x.id)];
  const { formSeq } = s.progress;
  check(
    "I32",
    formSeq === undefined
      ? e.transitionSeq === undefined
      : Number.isSafeInteger(e.transitionSeq) &&
          e.transitionSeq! > 0 &&
          e.transitionSeq! <= formSeq,
    "form precedence",
  );
  const validHost =
    e.formGeneration >= e.layers.length &&
    e.layers.length >= 1 &&
    ids.every((id) => id && !all.has(id) && all.add(id)) &&
    e.layers.every(
      (l) =>
        l.role === "pokemon" &&
        validLayer(s, l) &&
        (definition(s, l.card).category === "pokemon" || !!definition(s, l.card).asPokemon),
    ) &&
    e.attachments.every((x) => x.host === e.id && validAttachment(s, x));
  check("I03", validHost, a + " host or form");
}
function checkCounters(s: Position, check: InvariantCheck, a: SeatId, e: Model.InPlayEntityRecord) {
  const { next } = s,
    task = s.progress.task;
  const validCounters =
    natural(e.damageCounters) &&
    (!e.layers.length ||
      (remainingHP(s, e) > 0 && !e.pendingKnockout) ||
      task?.kind === "checkup" ||
      (s.window === "Z" && s.checkpointOrigin === "end_turn" && s.stack[0]?.returnTarget === "Z") ||
      (s.window === "M" && next.type === "decision" && s.stack[0]?.returnTarget === "M") ||
      ["A4", "A5", "A6", "A7", "K"].includes(s.window));
  check("I04", validCounters, a + " counters or conditions");
}
function checkPlayerBoard(s: Position, check: InvariantCheck, a: SeatId, all: Set<string>) {
  const p = s.players[a];
  const cards = [
    ...(s.stadium?.owner === a ? [s.stadium.card] : []),
    ...(s.progress.reset?.seat === a ? s.progress.reset.cards : []),
    ...p.hand,
    ...p.deck,
    ...p.discard,
    ...p.lostZone,
    ...p.prizes.flatMap((x) => (x.card ? [x.card] : [])),
    ...s.staging.filter((x) => x.owner === a).map((x) => x.card),
  ];
  for (const e of board(p)) {
    checkHost(s, check, a, e, all);
    cards.push(...e.layers.flatMap((l) => l.cards), ...e.attachments.map((x) => x.card));
    checkCounters(s, check, a, e);
  }
  const conserved =
    cards.length === 60 &&
    new Set(cards).size === 60 &&
    cards.every((id) => s.instances[id]?.owner === a);
  check("I02", conserved, a + " conservation");
}
function checkPlayerUsage(s: Model.MatchState, check: InvariantCheck, a: SeatId) {
  const { events } = s,
    p = s.players[a];
  const since = events.slice(
    events.findLastIndex((e) => e.type === "window" && e.window === "T0" && e.seat === a) + 1,
  );
  const supporters = since.filter((e) => {
    if (e.type !== "trainerUsed" || e.seat !== a) return false;
    const card = definition(s, e.cards[0]!);
    return card.category === "trainer" && card.subtype === "supporter";
  });
  for (const kind of ["vstar", "gx"] as const) {
    const used = events.filter((e) => e.type === "power" && e.seat === a && e.powerKind === kind);
    check("I09", used.length === Number(kind === "vstar" ? p.vstarUsed : p.gxUsed), "power usage");
  }
  const used = events.flatMap((e) =>
    e.type === "knockout" && e.seat === a ? (e.usedEffects ?? []) : [],
  );
  check(
    "I09",
    new Set(used).size === used.length &&
      canonical(used) === canonical(p.knockoutEffectsUsed ?? []),
    "knockout usage",
  );
  check("I07", supporters.length === Number(p.supporterUsed), "supporter usage");
  for (const kind of ["attach", "retreat"] as const)
    check(
      "I09",
      since.filter((e) => e.type === kind && e.seat === a).length ===
        Number(kind === "attach" ? p.attached : p.retreated),
      a + " turn usage " + kind,
    );
  check("I11", evidence.referenceEpochValid(s, a), a + " reference epoch");
}
function checkLedger(s: Model.MatchState, check: InvariantCheck) {
  const { config: c, events, next, inputs, receipts } = s;
  const task = s.progress.task;
  let rng = initialRandom();
  const { records, ...rngState } = s.random;
  for (const r of records) {
    const size = Array.isArray(r.result) ? r.result.length : undefined;
    const step = consume(c.random, rng, r.purpose, size);
    check("I07", canonical(step.record) === canonical(r), "random record");
    rng = step.next;
  }
  check("I07", canonical(rng) === canonical(rngState), "random ledger");
  let start = 2,
    cursor = 1,
    chain = evidence.digest([evidence.digest(c), events.slice(0, 2), undefined]);
  const complete = inputs.length === s.commitVersion && receipts.length === s.commitVersion;
  check("I10", complete && s.eventCursor === events.length, "commit boundary");
  for (const [i, r] of receipts.entries()) {
    const input = inputs[i]!;
    const matches =
      r.seat === input.actorSeat &&
      r.commandId === input.commandId &&
      r.intent === evidence.intent(input);
    check("I10", matches && r.commitVersion === i + 1, "command receipt");
    const ordered =
      natural(r.eventEnd) && r.eventEnd >= start && natural(r.cursor) && r.cursor >= cursor;
    check("I10", ordered, "receipt boundary");
    chain = evidence.digest([chain, events.slice(start, r.eventEnd), input]);
    start = r.eventEnd;
    cursor = r.cursor;
  }
  check("I10", start === events.length && cursor === s.random.cursor, "final boundary");
  check("I10", chain === s.historyDigest, "history digest");
  const lastReceipt = receipts.at(-1);
  if (lastReceipt)
    check(
      "I10",
      lastReceipt.stateDigest === evidence.stateDigest(s) &&
        lastReceipt.nextDigest === evidence.digest(s.next) &&
        (!s.stack.length ||
          !!task ||
          (next.type === "decision" && next.group.opened === lastReceipt.commitVersion)),
      "commit evidence",
    );
}
function checkVisibility(s: Model.MatchState, check: InvariantCheck) {
  const ids = Object.keys(s.instances);
  for (const key of observerKeys) {
    const view = canonical(project(s, roleFor(key), s.events, s.progress.rps));
    check("I11", !ids.some((id) => view.includes('"' + id + '"')), "internal reference");
  }
}
function checkResult(s: Position, check: InvariantCheck, events: Model.StepJournal["events"]) {
  const { next } = s;
  const results = events.filter((e) => e.type === "result");
  const last = events.at(-2);
  const validResult = s.result
    ? next.type === "ended" &&
      (s.result.reason === "deck_out"
        ? last?.type === "window" &&
          last.window === "T1" &&
          !s.players[s.current].deck.length &&
          s.result.winner === other(s.current)
        : last?.type === "victory" && victory(last.facts) === s.result.winner) &&
      results.length === 1 &&
      canonical(events.at(-1)) === canonical({ type: "result", result: s.result })
    : !results.length && next.type !== "ended";
  check("I12", validResult, "terminal history");
}
function collect(run: (check: InvariantCheck) => void) {
  const errors: Violation[] = [];
  try {
    run((code, ok, detail) => {
      if (!ok) errors.push({ code, detail });
    });
  } catch {
    errors.push({ code: "I01", detail: "malformed snapshot" });
  }
  return errors;
}
function hotChecks(s: Position, check: InvariantCheck, events: Model.StepJournal["events"]) {
  const all = new Set<string>();
  check("I01", s.matchId === s.config.matchId, "match identity");
  const { next } = s;
  const validCapacity =
    canonical(s.pendingOverflows) === canonical(overflows(s)) &&
    (!s.pendingOverflows.length ||
      (["K", "H", "A4", "A5", "M", "C"].includes(s.window) &&
        next.type === "decision" &&
        next.group.prompts[0]?.kind === "overflow"));
  check("I03", validCapacity, "bench capacity");
  for (const a of seats) checkPlayerBoard(s, check, a, all);
  checkPending(s, check);
  checkObligations(s, check);
  checkFrameTasks(s, check);
  checkStrike(s, check);
  responses.checkContinuation(s, check);
  responses.checkCurrentPrompt(s, check);
  checkResult(s, check, events);
}
export function checkHotInvariants(
  ctx: Model.EngineContext,
  state: Model.MatchHotState,
  delta: Pick<Model.StepJournal, "events">,
) {
  return collect((check) => hotChecks({ ...state, ...ctx }, check, delta.events));
}
export function checkAuditInvariants(
  snapshot: Model.MatchState,
  behaviors?: Model.EngineContext["behaviors"],
) {
  const s = behaviors ? { ...snapshot, behaviors } : snapshot;
  return collect((check) => {
    hotChecks(s, check, s.events);
    checkOpening(s, check);
    checkHistory(s, check);
    checkConditions(s, check);
    checkAttackHistory(s, check);
    checkPayments(s, check);
    responses.checkAttackEvidence(s, check);
    checkObserverGenerations(s, check);
    const turns = evidence.checkTurnHistory(s, check);
    for (const a of seats) {
      checkRoster(s, check, a);
      const personal = turns.filter((e) => e.seat === a).length;
      check("I05", personal === s.players[a].personalTurns, a + " personal turns");
      evidence.checkPrizeHistory(s, check, a);
      checkPlayerUsage(s, check, a);
    }
    responses.checkPromptGroup(s, check);
    checkLedger(s, check);
    checkVisibility(s, check);
  });
}
export const checkInvariants = checkAuditInvariants;
