import { AttachmentMutation } from "./attachments.js";
import { Unresolved, protectedTarget } from "../../modifiers/rules.js";
import { isBasic, other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { MatchState, InPlayEntityRecord } from "../../state/model.js";
import { definition, pokemon, board, top, remainingHP } from "../../state/queries.js";
import { queryDamageResponseCards, damageResponseTarget } from "../../modifiers/active.js";
import { retaliationWitness } from "../../events/facts.js";
import type { DamageCalculationTrace } from "../../damage/pipeline.js";
import { healthy, applyCondition, type ConditionSpec } from "../../conditions/index.js";
import {
  effectiveTools,
  values,
  protectsFromAbility,
  queryEffectiveMaxHP,
  queryStaticConditionImmunity,
  suppressed,
} from "../../modifiers/index.js";

function recordAttackPrizeBonus(
  s: MatchState,
  e: InPlayEntityRecord,
  bonusPrize: number,
  basicOnly: boolean,
) {
  const extra = values(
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

export abstract class CombatMutation extends AttachmentMutation {
  attack(attack: string, card?: CardInstanceId) {
    this.s.events.push({
      type: "attack",
      seat: this.s.current,
      attack,
      ...(card ? { card } : {}),
    });
  }

  damage(
    seat: SeatId,
    trace: DamageCalculationTrace,
    e: InPlayEntityRecord,
    bonusPrize = 0,
    basicOnly = true,
  ) {
    const opponent = seat !== this.s.current;
    const full = e.damageCounters === 0,
      lethal = trace.D6 > 0 && trace.D6 >= remainingHP(this.s, e);
    if (opponent && lethal) recordAttackPrizeBonus(this.s, e, bonusPrize, basicOnly);
    if (opponent && trace.D6 > 0 && this.s.progress.hit)
      (this.s.progress.earlierHits ??= []).push(this.s.progress.hit);
    if (opponent && trace.D6 > 0)
      this.s.progress.hit = {
        target: e.id,
        full,
        lethal,
        damage: trace.D6,
      };
    e.damageCounters += trace.D6 / 10;
    const responses = this.reserveDamageResponses(seat, trace.D6, e);
    if (opponent && trace.D6 > 0) this.s.attackDamaged.push(e.id);
    else if (trace.input.prevented && trace.D5)
      this.s.events.push({ type: "effectBlocked", seat, target: e.id, count: trace.D5 / 10 });
    if (trace.D6)
      this.s.events.push({
        type: "damage",
        seat,
        ...(trace.input.bench ? { bench: this.s.players[seat].bench.indexOf(e) } : {}),
        target: e.id,
        full,
        lethal,
        maxHP: queryEffectiveMaxHP(this.s, e),
        trace,
        ...(responses.length ? { responseTools: responses } : {}),
        ...retaliationWitness(this.s, seat, e),
        remaining: remainingHP(this.s, e),
      });
  }

  private reserveDamageResponses(seat: SeatId, damage: number, e: InPlayEntityRecord) {
    const s = this.s;
    if (seat === s.current || damage <= 0 || e !== s.players[seat].active) return [];
    const responses = queryDamageResponseCards(s, e);
    if (responses.length)
      (s.progress.damageResponses ??= []).push(
        ...responses.filter((card) => !s.progress.damageResponses?.includes(card)),
      );
    return responses;
  }

  orderDamageResponses(order: number[]) {
    const queue = this.s.progress.damageResponses!;
    this.s.progress.damageResponses = order.map((i) => queue[i]!);
  }

  nextDamageResponse() {
    const s = this.s;
    const card = s.progress.damageResponses?.shift();
    if (!s.progress.damageResponses?.length) delete s.progress.damageResponses;
    if (!card) return false;
    const d = definition(s, card);
    this.pushFrame(
      d.onActiveAttackDamage!,
      [card],
      "A7",
      damageResponseTarget(s, card),
      undefined,
      other(s.current),
    );
    return true;
  }

  finishDamage() {
    const s = this.s,
      p = s.players[s.current];
    for (const t of s.progress.delayed.splice(0)) {
      const host = board(p).find((x) => x.id === t.host);
      if (
        !host ||
        !p.discard.includes(t.card) ||
        s.events.slice(t.event + 1).some((x) => x.type === "attached" && x.card === t.card)
      )
        continue;
      p.discard.splice(p.discard.indexOf(t.card), 1);
      this.bind(t.card, host, "discard");
    }
    this.window("A6");
    this.s.events.push({ type: "attackDamageRecipients", targets: this.s.attackDamaged });
    this.s.attackDamaged = [];
    this.s.modifiers = this.s.modifiers.filter((m) => m.duration !== "until_attack_end");
  }

  discardTop(seat: SeatId, count: number) {
    const cards = this.s.players[seat].deck.splice(0, count);
    this.send(cards);
    return cards.length;
  }

  discardTopEnergyCount(count: number) {
    const s = this.s,
      p = s.players[s.current],
      cards = p.deck.splice(0, count);
    this.send(cards);
    return cards.filter((id) => p.discard.includes(id) && definition(s, id).category === "energy")
      .length;
  }

  counters(seat: SeatId, count: number) {
    const s = this.s,
      e = s.players[seat].active!;
    e.damageCounters += count;
    s.events.push({ type: "damageCountersPlaced", seat, target: e.id, count });
  }

  countersOn(seat: SeatId, e: InPlayEntityRecord, count: number) {
    e.damageCounters += count;
    this.s.events.push({ type: "damageCountersPlaced", seat, target: e.id, count });
  }

  placeCounters(seat: SeatId, e: InPlayEntityRecord, count: number) {
    if (!count) return 0;
    const s = this.s,
      protection = { ...pokemon(s, e).protections, ...e.protections };
    if (
      s.window === "A5"
        ? protectedTarget(s, e) || protection.preventAttackEffects
        : (protection.preventTrainerEffects &&
            s.staging.some((item) => item.purpose === "in_use_trainer")) ||
          (this.isPokemonAbility() && protectsFromAbility(s, e, this.effectSeat))
    ) {
      s.events.push({ type: "effectBlocked", seat, target: e.id, count });
      return 0;
    }
    e.damageCounters += count;
    s.events.push({ type: "damageCountersPlaced", seat, target: e.id, count });
    return count;
  }

  moveCounters(count: number) {
    const s = this.s,
      f = s.stack.at(-1)!,
      seat = other(f.controller);
    const plan = f.stepState;
    if (plan?.kind !== "move_counters") throw Error("missing counter transfer");
    const from = board(s.players[f.controller]).find((e) => e.id === plan.from)!;
    const to = board(s.players[seat]).find((e) => e.id === plan.to)!;
    from.damageCounters -= count;
    const blocked = this.isPokemonAbility() && protectsFromAbility(s, to, f.controller);
    if (blocked) {
      s.events.push({ type: "damageCountersRemoved", seat: f.controller, source: from.id, count });
      s.events.push({ type: "effectBlocked", seat, target: to.id, count });
    } else {
      to.damageCounters += count;
      s.events.push({ type: "damageCountersMoved", seat, source: from.id, target: to.id, count });
    }
    delete f.stepState;
    return { selectedTargets: [from.id, to.id], blocked };
  }

  moveCountersFromEach(target: InPlayEntityRecord, max: number) {
    const s = this.s,
      seat = other(this.effectSeat);
    const blocked = !!(
      protectedTarget(s, target) ||
      (target.protections?.preventAttackEffects ??
        pokemon(s, target).protections?.preventAttackEffects)
    );
    let total = 0;
    for (const source of board(s.players[this.effectSeat])) {
      const count = Math.min(max, source.damageCounters);
      if (!count) continue;
      source.damageCounters -= count;
      total += count;
      if (blocked)
        s.events.push({
          type: "damageCountersRemoved",
          seat: this.effectSeat,
          source: source.id,
          count,
        });
      else
        s.events.push({
          type: "damageCountersMoved",
          seat,
          source: source.id,
          target: target.id,
          count,
        });
    }
    if (blocked) s.events.push({ type: "effectBlocked", seat, target: target.id, count: total });
    else target.damageCounters += total;
    return { count: total, blocked };
  }

  selectTransferTarget(index: number) {
    const s = this.s,
      f = s.stack.at(-1)!;
    if (f.stepState?.kind === "move_counters")
      f.stepState.to = board(s.players[other(f.controller)])[index]!.id;
    else f.stepState = { kind: "move_counters", from: board(s.players[f.controller])[index]!.id };
  }

  heal(amount?: number, source?: InPlayEntityRecord) {
    const e = source ?? this.s.players[this.effectSeat].active!;
    const count = Math.min(e.damageCounters, (amount ?? Infinity) / 10);
    e.damageCounters -= count;
    if (amount !== undefined && count)
      this.s.events.push({
        type: "damageCountersRemoved",
        seat: this.effectSeat,
        source: e.id,
        count,
      });
    return count;
  }

  healBench(indices: number[]) {
    const p = this.s.players[this.effectSeat];
    for (const i of indices) p.bench[i]!.damageCounters = 0;
  }

  healTeam(amount?: number) {
    return board(this.s.players[this.effectSeat]).reduce(
      (healed, e) => healed + this.heal(amount, e),
      0,
    );
  }

  condition(seat: SeatId, spec: ConditionSpec) {
    const s = this.s,
      e = s.players[seat].active!;
    if (
      pokemon(s, e).immuneConditions ||
      queryStaticConditionImmunity(s, e, spec.kind) ||
      (this.isPokemonAbility() && protectsFromAbility(s, e, this.effectSeat)) ||
      (s.window === "A5" &&
        seat !== this.effectSeat &&
        (protectedTarget(s, e) ||
          e.protections?.preventAttackEffects ||
          pokemon(s, e).protections?.preventAttackEffects))
    )
      return;
    e.conditions = applyCondition(
      e.conditions,
      spec,
      {
        id: "condition:" + s.nextConditionSeq++,
        source: s.stack.at(-1)?.frameId ?? "rule",
      },
      this.effectSeat,
      s.players[this.effectSeat].personalTurns,
    );
  }

  clearPoison() {
    this.s.players[this.effectSeat].active!.conditions.poison = null;
  }

  markOpponentKnockout() {
    const s = this.s,
      seat = other(this.effectSeat),
      e = s.players[seat].active!;
    if (
      protectedTarget(s, e) ||
      (e.protections?.preventAttackEffects ?? pokemon(s, e).protections?.preventAttackEffects)
    ) {
      s.events.push({ type: "effectBlocked", seat, target: e.id, count: 1 });
      return false;
    }
    e.pendingKnockout = true;
    return true;
  }

  markSourceKnockout(card: CardInstanceId) {
    const e = board(this.s.players[this.effectSeat]).find(
      (host) => top(host) === card || host.attachments.some((a) => a.card === card),
    );
    if (!e) throw new Unresolved("knockout source left play");
    e.pendingKnockout = true;
  }

  knockout(seat: SeatId, index?: number) {
    const s = this.s,
      p = s.players[seat],
      e = index === undefined ? p.active! : p.bench[index]!;
    const prizes = values(s, seat, "zero_prize", e).length
      ? 0
      : Math.max(
          0,
          (pokemon(s, e).prizes ?? 1) +
            effectiveTools(s, e).reduce((n, a) => n + (definition(s, a.card).prizeDelta ?? 0), 0) +
            values(s, seat, "extra_prize", e).reduce((a, b) => a + b, 0) +
            (s.progress.attackPrizeBonus ?? [])
              .filter((bonus) => bonus.target === e.id)
              .reduce((sum, bonus) => sum + bonus.count, 0),
        );
    // Resolve the draw before discard replacements and before Prize selection.
    // Only a lethal hit in the current attack qualifies, never counters,
    // conditions, a lost HP bonus or a direct knockout effect.
    const attackStart = s.events.findLastIndex((event) => event.type === "attack");
    const byAttackDamage =
      s.checkpointOrigin === "attack" &&
      s.progress.strike?.turn === s.turn &&
      attackStart >= 0 &&
      s.events
        .slice(attackStart)
        .some((event) => event.type === "damage" && event.target === e.id && event.lethal) &&
      remainingHP(s, e) <= 0;
    if (
      byAttackDamage &&
      seat !== s.current &&
      !suppressed(s, e) &&
      e.attachments.some(
        (a) => a.role === "special_energy" && definition(s, a.card).energyProfile?.text === "gift",
      )
    ) {
      this.draw(seat, "effect", Math.min(p.deck.length, Math.max(0, 7 - p.hand.length)));
    }
    this.remove(
      seat,
      e,
      s.stadium && definition(s, s.stadium.card).stadiumRule === "knockouts_to_lost"
        ? "lost_zone"
        : "discard",
    );
    const knockoutId = s.events.length;
    s.events.push({
      type: "knockout",
      seat,
      card: top(e),
      knockoutId,
      prizes,
      origin: s.checkpointOrigin,
      ...(byAttackDamage ? { byAttackDamage: true } : {}),
    });
    for (let i = 0; i < prizes; i++) s.pendingPrizes.push({ seat: other(seat), knockoutId });
  }

  endTurnKnockouts() {
    const s = this.s,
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

  override clear(e: InPlayEntityRecord) {
    for (const key of ["survival", "protection"] as const)
      if (this.s.progress.locks[key]?.target === e.id) delete this.s.progress.locks[key];
    this.clearConditions(e);
    this.s.modifiers = this.s.modifiers.filter(
      (m) => !(m.attackApplied && m.scope === "entity" && m.target === e.id),
    );
  }

  clearConditions(e: InPlayEntityRecord) {
    e.conditions = healthy();
    e.statuses = [];
  }
}
