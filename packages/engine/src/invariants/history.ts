import { calculateDamage } from "../damage/pipeline.js";
import type { InvariantCheck } from "../state/evidence.js";
import { seats } from "../domain/content.js";
import { board, definition } from "../state/queries.js";
import { canonical, type MatchState } from "../state/model.js";
import { collectScriptMainActions } from "../behaviors/actions.js";
import { conflict } from "../modifiers/rules.js";
export function checkHistory(s: MatchState, check: InvariantCheck) {
  const p = s.players[s.current],
    open = s.next.type === "action";
  checkDamage(s, check);
  checkConclusions(s, check);
  checkActivation(s, check);
  checkTurns(s, check);
  const statistics =
    s.stats.knockouts === s.events.filter((e) => e.type === "knockout").length &&
    s.stats.evolutions === s.events.filter((e) => e.type === "evolved").length;
  check("I10", statistics, "match statistics");
  const validOpening = seats.every(
    (a) =>
      s.events.filter((x) => x.type === "mulligan" && x.seat === a).length <=
        s.players[a].deckEpoch &&
      (!s.players[a].active ||
        s.turn ||
        definition(s, s.players[a].active!.layers[0]!.card).setup !== "ban"),
  );
  check("I21", validOpening, "opening hand round");
  const validForms = seats.every((a) =>
    board(s.players[a]).every(
      (y) =>
        y.formGeneration >= y.layers.length &&
        y.layers.length > 0 &&
        (!y.conditions.poison || !!y.conditions.poison.id),
    ),
  );
  check("I27", validForms, "condition and form identity");
  if (open) {
    const before = canonical(p);
    collectScriptMainActions(s, s.current);
    check("I31", canonical(p) === before, "read-only preflight");
  }
}
function checkTurns(s: MatchState, check: InvariantCheck) {
  type History = NonNullable<MatchState["players"]["A"]["turnAttacks"]>;
  const records = () => ({ turnAttacks: [] as History, previousAttacks: [] as History });
  const history = { A: records(), B: records() };
  let previous: MatchState["previousTurn"] = null,
    current: MatchState["previousTurn"] = null;
  let phase: "end_turn" | "checkup" | undefined;
  for (const e of s.events) {
    if (e.type === "window" && e.window === "T0") {
      const h = history[e.seat];
      h.previousAttacks = h.turnAttacks;
      h.turnAttacks = [];
      phase = undefined;
      previous = current;
      current = { turn: e.turn, seat: e.seat, knockouts: [] };
    }
    if (e.type === "window" && e.window === "Z") phase = "end_turn";
    if (e.type === "window" && e.window === "C") phase = "checkup";
    if (e.type === "executed") history[e.seat].turnAttacks.push(e.move);
    if (e.type !== "knockout") continue;
    const timing = e.origin === "attack" || e.origin === "effect" ? undefined : e.origin;
    check("I05", timing === phase, "knockout phase");
    // Reconstruct from the turn clock independently of the live origin filter.
    if (phase !== "checkup")
      current?.knockouts.push({
        victimSeat: e.seat,
        topCard: e.card,
        byAttackDamage: !!e.byAttackDamage,
      });
  }
  for (const seat of seats) {
    const { turnAttacks = [], previousAttacks = [] } = s.players[seat];
    check(
      "I13",
      canonical(history[seat]) === canonical({ turnAttacks, previousAttacks }),
      "executed attacks",
    );
  }
  check("I05", canonical(previous) === canonical(s.previousTurn), "previous turn");
  const losses = canonical(current?.knockouts ?? []);
  check("I05", losses === canonical(s.turnKnockouts), "turn knockouts");
}
function checkActivation(s: MatchState, check: InvariantCheck) {
  let seq = Number(!!s.first),
    turn = 0;
  const active = { A: Number(s.first === "B"), B: Number(s.first === "A") };
  const moved: Record<"A" | "B", number | null> = { A: null, B: null };
  for (const e of s.events) {
    if (e.type === "window" && e.window === "T0") turn = e.turn;
    if (e.type === "activation") active[e.seat] = ++seq;
    if (e.type === "play" && s.players[e.seat].active?.layers[0]?.card === e.card)
      moved[e.seat] = null;
    if (e.type === "retreat" || e.type === "switched" || e.type === "promote") moved[e.seat] = turn;
  }
  const valid = s.transitionSeq === seq && canonical(active) === canonical(s.progress.activeSince);
  check("I32", valid, "activation provenance");
  for (const seat of seats) {
    const host = s.players[seat].active;
    check("I32", !host || host.movedToActiveTurn === moved[seat], "active movement");
  }
  check("I32", !s.turn || !conflict(s), "suppression evidence");
}
function checkDamage(s: MatchState, check: InvariantCheck) {
  const lethal = new Set<string>();
  for (const event of s.events) {
    if (event.type === "window" && event.window === "A1") lethal.clear();
    if (event.type === "damage") {
      const validDamage =
        canonical(calculateDamage(event.trace.input)) === canonical(event.trace) &&
        !!event.trace.input.bench === (event.bench !== undefined) &&
        (event.bench === undefined || (Number.isInteger(event.bench) && event.bench >= 0)) &&
        event.lethal === event.remaining <= 0 &&
        event.full === (event.remaining + event.trace.D6 === event.maxHP);
      check("I16", validDamage, "D1–D6 evidence");
      if (event.lethal) lethal.add(event.target);
    }
    if (event.type === "survival") {
      const saved = lethal.has(event.target) && event.remaining === 10;
      check("I16", saved, "survival requires a lethal hit");
      lethal.delete(event.target);
    }
  }
  checkBatch(s, check);
}
function checkBatch(s: MatchState, check: InvariantCheck) {
  for (const [index, event] of s.events.entries()) {
    if (event.type === "attachBatch") {
      const attached =
        event.members.length >= 1 &&
        event.members.length <= 2 &&
        new Set(event.members).size === event.members.length &&
        event.members.every((card, i) => {
          const fact = s.events[index + i + 1];
          return (
            fact?.type === "attached" &&
            fact.originZone === "hand" &&
            fact.entityId === event.target &&
            fact.card === card
          );
        });
      check("I19", attached, "batch member facts");
    }
  }
}
function checkConclusions(s: MatchState, check: InvariantCheck) {
  const conclusions = new Set<string>(),
    unawakened = new Set<string>(),
    followups = new Set<string>();
  for (const event of s.events) {
    if (
      event.type === "sleepCheck" ||
      event.type === "burnCheck" ||
      event.type === "sleepFollowup"
    ) {
      const key = [event.turn, event.target, event.instance].join("/");
      if (event.type === "sleepCheck") {
        const fixed =
          !conclusions.has(key) &&
          event.count === event.flips.length &&
          event.awake === event.flips.filter(Boolean).length >= event.required;
        check("I15", fixed, "fixed sleep conclusion");
        if (!event.awake) unawakened.add(key);
      } else if (event.type === "burnCheck") {
        const cured = !conclusions.has(key) && event.cured === (event.heads && !event.blocked);
        check("I22", cured, "burn blocker outcome");
      } else {
        const delivery = key + "/" + event.effect;
        check("I24", unawakened.has(key) && !followups.has(delivery), "C5 delivery");
        followups.add(delivery);
      }
      conclusions.add(key);
    }
  }
}
