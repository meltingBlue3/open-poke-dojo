import { topCopy } from "../modifiers/abilities.js";
import type { InvariantCheck } from "../state/evidence.js";
import { other, scriptId } from "../domain/content.js";
import { board, definition, remainingHP } from "../state/queries.js";
import { canonical, type MatchState, type Position } from "../state/model.js";
import { damageTargets, copyableAttacks, executingAttack, moves } from "../modifiers/rules.js";
import { validDamageResponseQueue } from "./damage-response.js";
export function checkStrike(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    open = s.next.type === "action";
  checkCopy(s, check);
  checkTarget(s, check);
  checkHits(s, check);
  const strike = g.strike;
  const validChain =
    (!strike || ([1, 2].includes(strike.count) && strike.turn === s.turn && !open)) &&
    (t?.kind !== "second" ||
      (s.window === "V" &&
        !!strike &&
        strike.count === 1 &&
        t.moves.length &&
        canonical(t.moves) === canonical(moves(s, true))));
  check("I13", validChain, "attack chain");
}
function checkCopy(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    p = s.players[s.current];
  if (t?.kind === "copy_attack" || t?.kind === "copy_bench_attack") {
    const move = executingAttack(s, t.move)?.declared;
    const allowedCopy =
      s.window === "A3" &&
      p.active &&
      g.strike?.user === p.active.id &&
      !g.strike.copied &&
      g.strike.attack === t.move &&
      move &&
      (t.kind === "copy_attack"
        ? move.copy?.from === "opponent" || !!topCopy(s, move)
        : move.copy?.from === "bench") &&
      copyableAttacks(s, move).length > 0;
    check("I06", allowedCopy, "native attack selection before damage");
  }
}
function checkTarget(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    p = s.players[s.current];
  if (t?.kind === "damage_target") {
    const { slots, count } = damageTargets(s, p.active ? executingAttack(s, t.move) : undefined);
    const chosen = t.chosen ?? [];
    const validRecipient =
      s.window === "A4" &&
      p.active &&
      g.strike?.attack === t.move &&
      new Set(chosen).size === chosen.length &&
      chosen.length < count &&
      chosen.every((i) => slots.includes(i)) &&
      s.next.type === "decision" &&
      s.next.group.prompts[0]?.kind === "select_target";
    check("I06", validRecipient, "damage recipient before D1");
  }
}
function checkHits(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    r = s.players[other(s.current)];
  const validHits =
    (!g.earlierHits ||
      (g.hit &&
        g.earlierHits.every(
          (hit) => hit.damage > 0 && board(r).some((y) => y.id === hit.target),
        ))) &&
    (!g.hit ||
      (["A5", "A6", "K"].includes(s.window) &&
        board(r).some((y) => y.id === g.hit!.target) &&
        g.hit.damage > 0)) &&
    (t?.kind !== "survive" ||
      (s.window === "K" &&
        board(r).some(
          (y) =>
            y.id === t.target &&
            remainingHP(s, y) === 10 &&
            y.attachments.some(
              (a) =>
                a.id === t.tool &&
                s.behaviors?.get(scriptId(definition(s, a.card).script) ?? "")
                  ?.wouldSurviveLethalHit,
            ),
        )));
  check("I16", validHits, "lethal hit or survival disposal");
}
export function checkAttackHistory(s: MatchState, check: InvariantCheck) {
  const g = s.progress,
    pending = g.task ?? g.interrupted,
    r = s.players[other(s.current)];
  checkDiscard(s, check);
  if (g.strike) {
    const start = s.events.findLastIndex((e) => e.type === "attack");
    const hits = s.events.slice(start + 1).filter((e) => e.type === "damage");
    const declared = s.events[start];
    const matchesStrike =
      declared?.type === "attack" &&
      declared.attack === g.strike.attack &&
      canonical(g.strike.lethal) === canonical(hits.filter((h) => h.lethal).map((h) => h.target)) &&
      g.strike.retaliationCounters === hits.reduce((n, h) => n + (h.retaliationCounters ?? 0), 0);
    check("I13", matchesStrike, "strike evidence");
  }
  check("I06", validDamageResponseQueue(s), "pending damage responses");
  const switched =
    pending?.kind !== "damage" ||
    (s.window === "A4" &&
      r.active?.id === pending.target &&
      s.events.findLast((x) => x.type === "switched" || x.type === "window")?.type === "switched");
  check("I20", switched, "switch dependency");
}
function checkDiscard(s: MatchState, check: InvariantCheck) {
  const g = s.progress,
    p = s.players[s.current];
  if (["A3", "A4", "A5"].includes(s.window)) {
    const start = s.events.findLastIndex((x) => x.type === "window" && x.window === "A1");
    for (const event of s.events.slice(start + 1))
      if (
        event.type === "reattachmentScheduled" &&
        !s.events.slice(event.event + 1).some((x) => x.type === "attached" && x.card === event.card)
      )
        check(
          "I29",
          g.delayed.some((x) => x.card === event.card && x.event === event.event),
          "missing discard task",
        );
  }
  const delayedInDiscard = g.delayed.every(
    (d) =>
      ["A3", "A4", "A5"].includes(s.window) &&
      p.discard.includes(d.card) &&
      !!s.behaviors?.get(scriptId(definition(s, d.card).script) ?? "")?.didDetach &&
      g.strike?.user === d.host &&
      s.events[d.event]?.type === "cardsDiscarded",
  );
  check("I29", delayedInDiscard, "discard occupancy");
}
