import { matchesFilter } from "../choices/filters.js";
import type {
  FormLayer,
  AttachmentRecord,
  InPlayEntityRecord,
  MatchState,
} from "../state/model.js";
import {
  intent,
  stateDigest,
  digest,
  paymentEvidence,
  referenceEpochValid,
  checkPrizeHistory,
  checkTurnHistory,
  type InvariantCheck,
} from "../state/evidence.js";
import { overflows } from "../modifiers/index.js";
import { isHandCost, seats, other, validateDeck, type SeatId } from "../domain/content.js";
import { victory } from "../checkpoints/victory.js";
import { instanceId, manifest } from "../effects/mutate.js";
import { canonical } from "../state/model.js";
import { board, definition, remainingHP } from "../state/queries.js";
import { consume, type RandomState } from "../random/index.js";
import { project } from "../visibility/projector.js";
import { advancedChecks } from "./advanced.js";
import { checkAttackEvidence, checkContinuation, checkPromptGroup } from "./damage-response.js";
function validLayer(s: MatchState, l: FormLayer) {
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
function validAttachment(s: MatchState, x: AttachmentRecord) {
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
function checkOpening(s: MatchState, check: InvariantCheck) {
  const { config: c, events } = s;
  check(
    "I01",
    c.matchId &&
      canonical(s.manifest) === canonical(manifest(c)) &&
      Object.values(s.manifest).every(Boolean) &&
      Object.keys(s.instances).length === 120 &&
      Object.keys(s.players).length === 2 &&
      c.rules.deckSize === 60 &&
      c.rules.prizeCount === 6 &&
      c.rules.benchSize === 5 &&
      c.rules.copyLimit === 4,
    "opening manifest",
  );
  const choice = events[1];
  check(
    "I01",
    choice?.type === "choice" &&
      choice.choiceHolder === s.choiceHolder &&
      s.choiceHolder === (s.random.records[0]?.result ? "A" : "B"),
    "choice holder",
  );
}
function checkPending(s: MatchState, check: InvariantCheck) {
  const task = s.progress.task;
  check(
    "I06",
    !s.triggers.length || task?.kind === "batch" || s.progress.interrupted?.kind === "batch",
    "unprocessed triggers",
  );
  check("I07", !s.stack.length || !s.pendingPrizes.length, "premature prize");
  check(
    "I06",
    !s.attackDamaged.length ||
      (s.window === "A5" &&
        s.stack.length > 0 &&
        s.attackDamaged.every((id) => board(s.players[other(s.current)]).some((e) => e.id === id))),
    "attack response",
  );
}
function checkPayments(s: MatchState, check: InvariantCheck) {
  for (const frame of s.stack) {
    const payments = frame.locals.flatMap((x) => x.paidCards ?? []);
    check(
      "I07",
      new Set(payments).size === payments.length && frame.costCommitted === payments.length > 0,
      "cost commitment",
    );
    for (const [index, cost] of frame.nodes.slice(0, frame.stepIndex).entries()) {
      if (!isHandCost(cost)) continue;
      const paid = frame.locals[index]?.paidCards ?? [];
      check(
        "I07",
        frame.costCommitted &&
          paid.length === cost.count &&
          new Set(paid).size === paid.length &&
          paid.every(
            (card) =>
              (!cost.filter ||
                matchesFilter(definition(s, card), cost.filter, s.config.rules.toolsAreItems)) &&
              !frame.sourceCards.includes(card),
          ) &&
          paymentEvidence(s, frame, paid, cost.kind === "pay_lost_zone_cost"),
        "payment evidence",
      );
    }
  }
}
function checkObserverGenerations(s: MatchState, check: InvariantCheck) {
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
function checkRoster(s: MatchState, check: InvariantCheck, a: SeatId) {
  const c = s.config,
    deck = c.decks[a];
  check(
    "I01",
    validateDeck(deck, c.content, c.rules) &&
      deck.every((printId, i) => {
        const id = instanceId(a, i);
        return canonical(s.instances[id]) === canonical({ id, owner: a, printId });
      }),
    a + " roster",
  );
}
function checkHost(
  s: MatchState,
  check: InvariantCheck,
  a: SeatId,
  e: InPlayEntityRecord,
  all: Set<string>,
) {
  const ids = [e.id, ...e.layers.map((l) => l.id), ...e.attachments.map((x) => x.id)];
  check(
    "I03",
    e.formGeneration >= e.layers.length &&
      e.layers.length >= 1 &&
      ids.every((id) => id && !all.has(id) && all.add(id)) &&
      e.layers.every(
        (l) =>
          l.role === "pokemon" &&
          validLayer(s, l) &&
          (definition(s, l.card).category === "pokemon" || !!definition(s, l.card).asPokemon),
      ) &&
      e.attachments.every((x) => x.host === e.id && validAttachment(s, x)),
    a + " host or form",
  );
}
function checkCounters(s: MatchState, check: InvariantCheck, a: SeatId, e: InPlayEntityRecord) {
  const { next } = s,
    task = s.progress.task;
  check(
    "I04",
    natural(e.damageCounters) &&
      new Set(e.statuses).size === e.statuses.length &&
      e.statuses.every((x) => ["sleep", "paralysis", "confusion", "poison", "burn"].includes(x)) &&
      e.statuses.filter((x) => !["burn", "poison"].includes(x)).length <= 1 &&
      (!e.layers.length ||
        (remainingHP(s, e) > 0 && !e.pendingKnockout) ||
        task?.kind === "checkup" ||
        (s.window === "M" && next.type === "decision" && s.stack[0]?.returnTarget === "M") ||
        ["A4", "A5", "A6"].includes(s.window) ||
        ["A7", "K"].includes(s.window)),
    a + " counters or conditions",
  );
}
function checkPlayerBoard(s: MatchState, check: InvariantCheck, a: SeatId, all: Set<string>) {
  const p = s.players[a],
    { next } = s;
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
  check(
    "I03",
    canonical(s.pendingOverflows) === canonical(overflows(s)) &&
      (!s.pendingOverflows.length ||
        (["K", "H", "A4", "A5", "M", "C"].includes(s.window) &&
          next.type === "decision" &&
          next.group.prompts[0]?.kind === "overflow")),
    a + " bench",
  );
  for (const e of board(p)) {
    checkHost(s, check, a, e, all);
    cards.push(...e.layers.flatMap((l) => l.cards), ...e.attachments.map((x) => x.card));
    checkCounters(s, check, a, e);
  }
  check(
    "I02",
    cards.length === 60 &&
      new Set(cards).size === 60 &&
      cards.every((id) => s.instances[id]?.owner === a),
    a + " conservation",
  );
}
function checkPersonalTurns(
  s: MatchState,
  check: InvariantCheck,
  a: SeatId,
  turns: ReturnType<typeof checkTurnHistory>,
) {
  const p = s.players[a];
  check(
    "I05",
    turns.filter((e) => e.type === "window" && e.seat === a).length === p.personalTurns,
    a + " personal turns",
  );
}
function checkPlayerUsage(s: MatchState, check: InvariantCheck, a: SeatId) {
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
  check("I07", supporters.length === Number(p.supporterUsed), "supporter usage");
  for (const kind of ["attach", "retreat"] as const)
    check(
      "I09",
      since.filter((e) => e.type === kind && e.seat === a).length ===
        Number(kind === "attach" ? p.attached : p.retreated),
      a + " turn usage " + kind,
    );
  check("I11", referenceEpochValid(s, a), a + " reference epoch");
}
function checkLedger(s: MatchState, check: InvariantCheck) {
  const { config: c, events, next } = s,
    task = s.progress.task;
  let rng: RandomState = { source: c.random, cursor: 0, records: [] };
  for (const r of s.random.records)
    rng = consume(rng, r.purpose, Array.isArray(r.result) ? r.result.length : undefined);
  check("I07", canonical(rng) === canonical(s.random), "random ledger");
  check(
    "I10",
    s.commitVersion === s.inputs.length &&
      s.receipts.length === s.commitVersion &&
      s.receipts.every((r, i) => {
        const input = s.inputs[i]!;
        return (
          r.seat === input.actorSeat &&
          r.commandId === input.commandId &&
          r.intent === intent(input) &&
          natural(r.eventEnd) &&
          natural(r.cursor) &&
          r.eventEnd >= (s.receipts[i - 1]?.eventEnd ?? 2) &&
          r.cursor >= (s.receipts[i - 1]?.cursor ?? 1) &&
          r.commitVersion === i + 1
        );
      }) &&
      (s.receipts.at(-1)?.eventEnd ?? 2) === events.length &&
      (s.receipts.at(-1)?.cursor ?? 1) === s.random.cursor,
    "commit boundary",
  );
  const lastReceipt = s.receipts.at(-1);
  if (lastReceipt)
    check(
      "I10",
      lastReceipt.stateDigest === stateDigest(s) &&
        lastReceipt.nextDigest === digest(s.next) &&
        (!s.stack.length ||
          !!task ||
          (next.type === "decision" && next.group.opened === lastReceipt.commitVersion)),
      "commit evidence",
    );
}
function checkVisibilityAndResult(s: MatchState, check: InvariantCheck) {
  const { events, next } = s;
  for (const observer of [
    { role: "spectator" },
    { role: "public_replay" },
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
  ] as const) {
    const view = canonical(project(s, observer));
    check(
      "I11",
      !Object.keys(s.instances).some((id) => view.includes('"' + id + '"')),
      "internal reference",
    );
  }
  const results = events.filter((e) => e.type === "result");
  const last = events.at(-2);
  check(
    "I12",
    s.result
      ? next.type === "ended" &&
          (s.result.reason === "deck_out"
            ? last?.type === "window" &&
              last.window === "T1" &&
              !s.players[s.current].deck.length &&
              s.result.winner === other(s.current)
            : last?.type === "victory" && victory(last.facts) === s.result.winner) &&
          results.length === 1 &&
          canonical(events.at(-1)) === canonical({ type: "result", result: s.result })
      : !results.length && next.type !== "ended",
    "terminal history",
  );
}
export function checkInvariants(s: MatchState) {
  const errors: Violation[] = [];
  const check: InvariantCheck = (code, ok, detail) => {
    if (!ok) errors.push({ code, detail });
  };
  try {
    checkOpening(s, check);
    advancedChecks(s, check);
    checkPending(s, check);
    checkPayments(s, check);
    checkAttackEvidence(s, check);
    checkObserverGenerations(s, check);
    const all = new Set<string>();
    const turns = checkTurnHistory(s, check);
    for (const a of seats) {
      checkRoster(s, check, a);
      checkPlayerBoard(s, check, a, all);
      checkPersonalTurns(s, check, a, turns);
      checkPrizeHistory(s, check, a);
      checkPlayerUsage(s, check, a);
    }
    checkContinuation(s, check);
    checkPromptGroup(s, check);
    checkLedger(s, check);
    checkVisibilityAndResult(s, check);
  } catch {
    errors.push({ code: "I01", detail: "malformed snapshot" });
  }
  return errors;
}
