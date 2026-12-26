import { canAffectTarget } from "../../modifiers/protection.js";
import { checkTarget, recordBlocked } from "./protection.js";
import { other, type SeatId, isBasic } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { Position, InPlayEntityRecord } from "../../state/model.js";
import { definition, board, top, pokemon, remainingHP } from "../../state/queries.js";
import { Unresolved } from "../../modifiers/rules.js";
import {
  ownerOf,
  suppressed,
  effectiveTools,
  queryEffectiveMaxHP,
  values as modifierValues,
} from "../../modifiers/index.js";
import { queryDamageResponseCards, damageResponseTarget } from "../../modifiers/active.js";
import { retaliationWitness } from "../../events/facts.js";
import type { DamageCalculationTrace } from "../../damage/pipeline.js";
import { applyCondition, type ConditionSpec } from "../../conditions/index.js";
import { type EngineTx, setWindow, effectSeat, emit, pushFrame } from "./core.js";
import { leavePlay } from "./board.js";
import { bind } from "./attachments.js";
import { takeForPlay } from "./movement.js";
import { draw } from "./zones.js";

function recordAttackPrizeBonus(
  s: Position,
  e: InPlayEntityRecord,
  bonusPrize: number,
  basicOnly: boolean,
) {
  const extra = modifierValues(
    s,
    s.current,
    "attack_damage_prize",
    s.players[s.current].active!,
    undefined,
    e,
  ).reduce((sum, n) => sum + n, 0);
  const count = extra + (!basicOnly || isBasic(pokemon(s, e)) ? bonusPrize : 0);
  if (count) (s.progress.attackPrizeBonus ??= []).push({ target: e.id, count });
}

export function attack(tx: EngineTx, attack: string, card: CardInstanceId, granted: boolean) {
  const s = tx.s;
  s.progress.strike = {
    user: s.players[s.current].active!.id,
    turn: s.turn,
    count: (s.progress.strike?.count ?? 0) + 1,
    granted,
    attack,
    lethal: [],
    retaliationCounters: 0,
  };
  emit(tx, {
    type: "attack",
    seat: tx.s.current,
    attack,
    card,
  });
}

export function damage(
  tx: EngineTx,
  seat: SeatId,
  trace: DamageCalculationTrace,
  e: InPlayEntityRecord,
  bonusPrize = 0,
  basicOnly = true,
) {
  const opponent = seat !== tx.s.current;
  const full = e.damageCounters === 0,
    lethal = trace.D6 > 0 && trace.D6 >= remainingHP(tx.s, e);
  const hit = opponent && trace.D6 > 0;
  if (hit) {
    const progress = tx.s.progress;
    if (lethal) recordAttackPrizeBonus(tx.s, e, bonusPrize, basicOnly);
    if (progress.hit) (progress.earlierHits ??= []).push(progress.hit);
    progress.hit = { target: e.id, full, lethal, damage: trace.D6 };
  }
  e.damageCounters += trace.D6 / 10;
  const responses = reserveDamageResponses(tx, seat, trace.D6, e);
  if (hit) tx.s.attackDamaged.push(e.id);
  else if (trace.input.prevented && trace.D5)
    emit(tx, { type: "effectBlocked", seat, target: e.id, count: trace.D5 / 10 });
  if (!trace.D6) return;
  const strike = tx.s.progress.strike;
  const witness = retaliationWitness(tx.s, seat, e);
  if (strike) {
    if (lethal) strike.lethal.push(e.id);
    strike.retaliationCounters += witness.retaliationCounters ?? 0;
  }
  emit(tx, {
    type: "damage",
    seat,
    ...(trace.input.bench ? { bench: tx.s.players[seat].bench.indexOf(e) } : {}),
    target: e.id,
    full,
    lethal,
    maxHP: queryEffectiveMaxHP(tx.s, e),
    trace,
    ...(responses.length ? { responseTools: responses } : {}),
    ...witness,
    remaining: remainingHP(tx.s, e),
  });
}

function reserveDamageResponses(tx: EngineTx, seat: SeatId, damage: number, e: InPlayEntityRecord) {
  const s = tx.s;
  if (seat === s.current || damage <= 0 || e !== s.players[seat].active) return [];
  const responses = queryDamageResponseCards(s, e);
  if (responses.length)
    (s.progress.damageResponses ??= []).push(
      ...responses.filter((card) => !s.progress.damageResponses?.includes(card)),
    );
  return responses;
}

export function orderDamageResponses(tx: EngineTx, order: number[]) {
  const queue = tx.s.progress.damageResponses!;
  tx.s.progress.damageResponses = order.map((i) => queue[i]!);
}

export function nextDamageResponse(tx: EngineTx) {
  const s = tx.s;
  const card = s.progress.damageResponses?.shift();
  if (!s.progress.damageResponses?.length) delete s.progress.damageResponses;
  if (!card) return false;
  const d = definition(s, card);
  pushFrame(
    tx,
    d.onActiveAttackDamage!,
    [card],
    "A7",
    damageResponseTarget(s, card),
    undefined,
    other(s.current),
  );
  return true;
}

export function finishDamage(tx: EngineTx) {
  const s = tx.s,
    p = s.players[s.current];
  for (const t of s.progress.delayed.splice(0)) {
    const host = board(p).find((x) => x.id === t.host);
    if (!host || !p.discard.includes(t.card)) continue;
    takeForPlay(tx, s.current, "discard", [t.card]);
    bind(tx, t.card, host, "discard");
  }
  setWindow(tx, "A6");
  emit(tx, { type: "attackDamageRecipients", targets: tx.s.attackDamaged });
  tx.s.attackDamaged = [];
  tx.s.modifiers = tx.s.modifiers.filter((m) => m.duration !== "until_attack_end");
}

export function counters(tx: EngineTx, seat: SeatId, count: number) {
  countersOn(tx, seat, tx.s.players[seat].active!, count);
}

export function countersOn(tx: EngineTx, seat: SeatId, e: InPlayEntityRecord, count: number) {
  e.damageCounters += count;
  emit(tx, { type: "damageCountersPlaced", seat, target: e.id, count });
}

export function placeCounters(tx: EngineTx, seat: SeatId, e: InPlayEntityRecord, count: number) {
  if (!count) return 0;
  if (checkTarget(tx, e, {}, count)) return 0;
  countersOn(tx, seat, e, count);
  return count;
}

export function moveCounters(tx: EngineTx, count: number) {
  const s = tx.s,
    f = s.stack.at(-1)!,
    seat = other(f.controller);
  const plan = f.stepState;
  if (plan?.kind !== "move_counters") throw Error("missing counter transfer");
  const from = board(s.players[f.controller]).find((e) => e.id === plan.from)!;
  const to = board(s.players[seat]).find((e) => e.id === plan.to)!;
  from.damageCounters -= count;
  const blocked = !canAffectTarget(tx, to);
  if (blocked) {
    emit(tx, { type: "damageCountersRemoved", seat: f.controller, source: from.id, count });
    recordBlocked(tx, to, count);
  } else {
    to.damageCounters += count;
    emit(tx, { type: "damageCountersMoved", seat, source: from.id, target: to.id, count });
  }
  delete f.stepState;
  return { selectedTargets: [from.id, to.id], blocked };
}

export function moveCountersFromEach(tx: EngineTx, target: InPlayEntityRecord, max: number) {
  const s = tx.s,
    seat = other(effectSeat(tx));
  const blocked = !canAffectTarget(tx, target);
  let total = 0;
  for (const source of board(s.players[effectSeat(tx)])) {
    const count = Math.min(max, source.damageCounters);
    if (!count) continue;
    source.damageCounters -= count;
    total += count;
    if (blocked)
      emit(tx, {
        type: "damageCountersRemoved",
        seat: effectSeat(tx),
        source: source.id,
        count,
      });
    else
      emit(tx, {
        type: "damageCountersMoved",
        seat,
        source: source.id,
        target: target.id,
        count,
      });
  }
  if (blocked) recordBlocked(tx, target, total);
  else target.damageCounters += total;
  return { count: total, blocked };
}

export function selectTransferTarget(tx: EngineTx, index: number) {
  const s = tx.s,
    f = s.stack.at(-1)!;
  if (f.stepState?.kind === "move_counters")
    f.stepState.to = board(s.players[other(f.controller)])[index]!.id;
  else f.stepState = { kind: "move_counters", from: board(s.players[f.controller])[index]!.id };
}

export function heal(tx: EngineTx, amount?: number, source?: InPlayEntityRecord) {
  const e = source ?? tx.s.players[effectSeat(tx)].active!;
  const count = Math.min(e.damageCounters, (amount ?? Infinity) / 10);
  if (!count || checkTarget(tx, e, {}, count)) return 0;
  e.damageCounters -= count;
  if (amount !== undefined)
    emit(tx, {
      type: "damageCountersRemoved",
      seat: ownerOf(tx.s, e),
      source: e.id,
      count,
    });
  return count;
}

export function healBench(tx: EngineTx, indices: number[]) {
  const p = tx.s.players[effectSeat(tx)];
  let healed = 0;
  for (const i of indices) {
    const target = p.bench[i]!;
    if (checkTarget(tx, target)) continue;
    target.damageCounters = 0;
    healed++;
  }
  return healed;
}

export function healTeam(tx: EngineTx, amount?: number) {
  return board(tx.s.players[effectSeat(tx)]).reduce((healed, e) => healed + heal(tx, amount, e), 0);
}

export function condition(tx: EngineTx, seat: SeatId, spec: ConditionSpec) {
  const s = tx.s,
    e = s.players[seat].active!;
  const denied = checkTarget(tx, e, { condition: spec.kind });
  if (denied) return denied;
  e.conditions = applyCondition(
    e.conditions,
    spec,
    {
      id: "condition:" + s.nextConditionSeq++,
      source: s.stack.at(-1)?.frameId ?? "rule",
    },
    effectSeat(tx),
    s.players[effectSeat(tx)].personalTurns,
  );
}

export function clearPoison(tx: EngineTx) {
  tx.s.players[effectSeat(tx)].active!.conditions.poison = null;
}

export function markOpponentKnockout(tx: EngineTx) {
  const s = tx.s,
    seat = other(effectSeat(tx)),
    e = s.players[seat].active!;
  if (checkTarget(tx, e)) return false;
  e.pendingKnockout = true;
  return true;
}

export function markSourceKnockout(tx: EngineTx, card: CardInstanceId) {
  const e = board(tx.s.players[effectSeat(tx)]).find(
    (host) => top(host) === card || host.attachments.some((a) => a.card === card),
  );
  if (!e) throw new Unresolved("knockout source left play");
  e.pendingKnockout = true;
}

export function knockout(tx: EngineTx, seat: SeatId, index?: number) {
  const s = tx.s,
    p = s.players[seat],
    e = index === undefined ? p.active! : p.bench[index]!;
  const prizes = modifierValues(s, seat, "zero_prize", e).length
    ? 0
    : Math.max(
        0,
        (pokemon(s, e).prizes ?? 1) +
          effectiveTools(s, e).reduce((n, a) => n + (definition(s, a.card).prizeDelta ?? 0), 0) +
          modifierValues(s, seat, "extra_prize", e).reduce((a, b) => a + b, 0) +
          (s.progress.attackPrizeBonus ?? [])
            .filter((bonus) => bonus.target === e.id)
            .reduce((sum, bonus) => sum + bonus.count, 0),
      );
  // Resolve the draw before discard replacements and before Prize selection.
  // Only a lethal hit in the current attack qualifies, never counters,
  // conditions, a lost HP bonus or a direct knockout effect.
  const byAttackDamage =
    s.checkpointOrigin === "attack" &&
    s.progress.strike?.turn === s.turn &&
    s.progress.strike.lethal.includes(e.id) &&
    remainingHP(s, e) <= 0;
  if (
    byAttackDamage &&
    seat !== s.current &&
    !suppressed(s, e) &&
    e.attachments.some(
      (a) => a.role === "special_energy" && definition(s, a.card).energyProfile?.text === "gift",
    )
  ) {
    draw(tx, seat, "effect", Math.min(p.deck.length, Math.max(0, 7 - p.hand.length)));
  }
  leavePlay(tx, seat, e, "knockout");
  const knockoutId = s.eventCursor;
  emit(tx, {
    type: "knockout",
    seat,
    card: top(e),
    knockoutId,
    prizes,
    origin: s.checkpointOrigin,
    ...(byAttackDamage ? { byAttackDamage: true } : {}),
  });
  s.stats.knockouts++;
  if (s.checkpointOrigin === "effect" || s.checkpointOrigin === "attack")
    s.turnKnockouts.push({ victimSeat: seat, topCard: top(e), byAttackDamage });
  for (let i = 0; i < prizes; i++)
    s.pendingPrizes.push({ seat: other(seat), knockoutId, isBonus: false });
}

export function endTurnKnockouts(tx: EngineTx) {
  const s = tx.s,
    p = s.players[s.current],
    active = p.active;
  if (
    !active ||
    !s.modifiers.some(
      (m) =>
        m.kind === "delayed_knockout" &&
        m.target === active.id &&
        m.expires?.seat === s.current &&
        m.expires.turn === p.personalTurns,
    )
  )
    return false;
  active.pendingKnockout = true;
  s.checkpointOrigin = "end_turn";
  return true;
}
