import { responseNodes, wasLethalAttack } from "../../damage/responses.js";
import type { DamageResponse } from "../../resolution/progress.js";
import { collectActiveScripts } from "../../behaviors/active.js";
import { readView } from "../../behaviors/view.js";
import { canAffectTarget } from "../../modifiers/protection.js";
import { checkTarget, recordBlocked } from "./protection.js";
import { other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { canonical, type Position, type InPlayEntityRecord } from "../../state/model.js";
import { definition, board, top, pokemon, remainingHP } from "../../state/queries.js";
import { Unresolved } from "../../modifiers/rules.js";
import * as modifiers from "../../modifiers/index.js";
import {
  queryDamageResponseCards,
  damageResponseTarget,
  delta,
  sum,
} from "../../modifiers/active.js";
import { retaliationWitness } from "../../events/facts.js";
import { applyCondition, type ConditionSpec } from "../../conditions/index.js";
import { type EngineTx, flip, setWindow, effectSeat, emit, pushFrame } from "./core.js";
import { leavePlay } from "./board.js";
import { bind, detach } from "./attachments.js";
import type { planAttackDamage } from "../../damage/scripts.js";
import { takeForPlay } from "./movement.js";
import { countersOn } from "./position.js";
export { countersOn };
import { draw } from "./zones.js";

function recordAttackPrizeBonus(s: Position, e: InPlayEntityRecord, bonusPrize: number) {
  const extra = modifiers
    .values(s, s.current, "attack_damage_prize", s.players[s.current].active!, undefined, e)
    .reduce((sum, n) => sum + n, 0);
  const count = extra + bonusPrize;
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

type DamagePlan = ReturnType<typeof planAttackDamage>;
export function damage(tx: EngineTx, batch: readonly DamagePlan[]) {
  for (const plan of batch) applyDamage(tx, plan);
  // Preserve every recipient's HP and response sources until the whole batch has landed.
  for (const { receiver, trace } of batch)
    for (const card of trace.input.consumedAttachments ?? []) {
      const index = receiver.attachments.findIndex((a) => a.card === card);
      detach(tx, receiver, index);
    }
}

function applyDamage(tx: EngineTx, { seat, trace, receiver: e, prizes }: DamagePlan) {
  const opponent = seat !== tx.s.current;
  const full = e.damageCounters === 0,
    lethal = trace.D6 > 0 && trace.D6 >= remainingHP(tx.s, e);
  const hit = opponent && trace.D6 > 0;
  if (hit) {
    const progress = tx.s.progress;
    if (lethal) recordAttackPrizeBonus(tx.s, e, prizes);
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
    maxHP: modifiers.queryEffectiveMaxHP(tx.s, e),
    trace,
    ...(responses.length ? { responses } : {}),
    ...witness,
    remaining: remainingHP(tx.s, e),
  });
}

function reserveDamageResponses(tx: EngineTx, seat: SeatId, damage: number, e: InPlayEntityRecord) {
  const s = tx.s;
  if (seat === s.current || damage <= 0) return [];
  const responses: DamageResponse[] =
    e === s.players[seat].active ? queryDamageResponseCards(s, e).map((card) => ({ card })) : [];
  for (const { script, source } of collectActiveScripts(s, "didTakeAttackDamage")) {
    if (
      source.seat !== seat ||
      !script.didTakeAttackDamage!(readView({ ...source, target: e, damage }))
    )
      continue;
    if (!script.effectExecute)
      throw new Unresolved("missing damage response executor", [script.id]);
    const { card, params } = source;
    responses.push({ card, script: script.id, ...(params && { params }) });
  }
  for (const response of responses) {
    const queue = (s.progress.damageResponses ??= []);
    if (!queue.some((x) => canonical(x) === canonical(response))) queue.push(response);
  }
  return responses;
}

export function orderDamageResponses(tx: EngineTx, order: number[]) {
  const queue = tx.s.progress.damageResponses!;
  tx.s.progress.damageResponses = order.map((i) => queue[i]!);
}

export function nextDamageResponse(tx: EngineTx) {
  const s = tx.s;
  const response = s.progress.damageResponses?.shift();
  if (!s.progress.damageResponses?.length) delete s.progress.damageResponses;
  if (!response) return false;
  const { card } = response;
  pushFrame(
    tx,
    responseNodes(s, response)!,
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
  const { blocked } = transferCounters(tx, from, to, count);
  delete f.stepState;
  return { selectedTargets: [from.id, to.id], blocked };
}

export function transferCounters(
  tx: EngineTx,
  from: InPlayEntityRecord,
  to: InPlayEntityRecord,
  count: number,
) {
  if (from === to || count <= 0 || count > from.damageCounters)
    throw Error("invalid counter transfer");
  if (checkTarget(tx, from, {}, count)) return { blocked: true };
  from.damageCounters -= count;
  const blocked = !canAffectTarget(tx, to);
  if (blocked) {
    emit(tx, {
      type: "damageCountersRemoved",
      seat: modifiers.ownerOf(tx.s, from),
      source: from.id,
      count,
    });
    recordBlocked(tx, to, count);
  } else {
    to.damageCounters += count;
    emit(tx, {
      type: "damageCountersMoved",
      seat: modifiers.ownerOf(tx.s, to),
      source: from.id,
      target: to.id,
      count,
    });
  }
  return { blocked };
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
      seat: modifiers.ownerOf(tx.s, e),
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

export function markKnockout(tx: EngineTx, e: InPlayEntityRecord) {
  if (checkTarget(tx, e)) return false;
  e.pendingKnockout = true;
  return true;
}
function prizeValue(s: Position, seat: SeatId, e: InPlayEntityRecord) {
  if (modifiers.values(s, seat, "zero_prize", e).length) return 0;
  const tools = modifiers.effectiveTools(s, e).map((a) => definition(s, a.card).prizeDelta ?? 0);
  const attack = s.progress.attackPrizeBonus ?? [];
  const bonus = sum(attack.filter((b) => b.target === e.id).map((b) => b.count));
  return Math.max(0, (pokemon(s, e).prizes ?? 1) + sum(tools) + delta(s, e, "extra_prize") + bonus);
}
function adjustedPrizes(
  tx: EngineTx,
  context: { victim: SeatId; target: InPlayEntityRecord; byAttackDamage: boolean },
) {
  const { s } = tx,
    coins = new Set<string>(),
    { victim: seat, target } = context,
    p = s.players[seat],
    base = prizeValue(s, seat, target);
  const usedEffects: string[] = [];
  let delta = 0;
  for (const { source, script } of collectActiveScripts(s, "wouldKnockOut")) {
    const effect = script.wouldKnockOut!(readView({ ...source, ...context }));
    if (!effect) continue;
    if (effect.coinKey !== undefined) {
      const key = effect.coinKey;
      if (
        !key.trim() ||
        effect.oncePerMatch ||
        !Number.isSafeInteger(effect.prizeDelta) ||
        effect.prizeDelta <= 0
      )
        throw new Unresolved("invalid prize response");
      if (!base || coins.has(key)) continue;
      coins.add(key);
      const heads = flip(tx, "knockout:" + key, source.seat);
      emit(tx, { type: "coinFlipped", seat: source.seat, flips: [heads] });
      if (!heads) continue;
    }
    if (effect.oncePerMatch) {
      if (source.seat !== seat) throw new Unresolved("invalid victim quota");
      if (!base || p.knockoutEffectsUsed?.includes(script.id)) continue;
      (p.knockoutEffectsUsed ??= []).push(script.id);
      usedEffects.push(script.id);
    }
    delta += effect.prizeDelta;
  }
  if (!Number.isSafeInteger(delta) || Math.abs(delta) > 60)
    throw new Unresolved("invalid prize count");
  return { prizes: base ? Math.max(0, base + delta) : 0, usedEffects };
}
export function knockout(tx: EngineTx, seat: SeatId, index?: number) {
  const s = tx.s,
    p = s.players[seat],
    e = index === undefined ? p.active! : p.bench[index]!;
  const byAttackDamage = wasLethalAttack(s, e);
  const context = { victim: seat, target: e, byAttackDamage };
  const { prizes, usedEffects } = adjustedPrizes(tx, context);
  for (const { source, script } of collectActiveScripts(s, "didKnockOut")) {
    const reward = script.didKnockOut!(readView({ ...source, ...context }));
    if (!reward) continue;
    const count = Math.min(s.players[source.seat].deck.length, reward.draw);
    if (!Number.isSafeInteger(count) || count < 0) throw new Unresolved("invalid knockout draw");
    if (count) draw(tx, source.seat, "effect", count);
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
    ...(usedEffects.length ? { usedEffects } : {}),
  });
  s.stats.knockouts++;
  if (s.checkpointOrigin !== "checkup")
    s.turnKnockouts.push({ victimSeat: seat, topCard: top(e), byAttackDamage });
  for (let i = 0; i < prizes; i++)
    s.pendingPrizes.push({ seat: other(seat), knockoutId, isBonus: false });
}

export function markDelayedKnockout(tx: EngineTx) {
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
    return;
  active.pendingKnockout = true;
}
