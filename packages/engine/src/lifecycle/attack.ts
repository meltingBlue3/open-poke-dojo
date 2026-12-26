import { evaluateValueExpr, needsOpponentHandInspection } from "../domain/expr.js";
import {
  executingAttack,
  copyableAttacks,
  Unresolved,
  damageTargets,
  protectedTarget,
  field as attackField,
  hasExtraEnergy,
} from "../modifiers/rules.js";
import {
  attacks,
  queryEffectiveWeakness,
  values as modifierValues,
  attackBaseDamage,
  queryAttackDamageModifiers,
} from "../modifiers/index.js";
import { checkpoint } from "../checkpoints/knockout.js";
import { other, type AttackSlotDefinition, type SeatId } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { InPlayEntityRecord } from "../state/model.js";
import type { Mutation } from "../effects/mutate.js";
import { board, pokemon, top } from "../state/queries.js";
import { calculateDamage, type DamageCalculationTrace } from "../damage/pipeline.js";
import { resolve, finishAttack } from "../effects/interpreter.js";
function failsDeclaration(m: Mutation, e: InPlayEntityRecord, move: AttackSlotDefinition) {
  const s = m.s,
    x = e.conditions.exclusive;
  const failed = move.externalCheck && !m.flip("external");
  if (failed || (x?.kind === "confusion" && !m.flip("confusion"))) {
    if (!failed && x?.kind === "confusion") {
      if (s.config.rules.granular) {
        m.pause({ kind: "confusion", target: e.id, count: x.selfDamageCounters });
        return true;
      }
      m.counters(s.current, x.selfDamageCounters);
    }
    m.closeChain();
    m.window("A7");
    checkpoint(m);
    return true;
  }
  return false;
}
export function attack(m: Mutation, id: string) {
  const s = m.s;
  m.window("A1");
  m.window("A2");
  const e = s.players[s.current].active!,
    move = attacks(s, e).find((a) => a.id === id);
  if (!move) throw Error("invalid attack slot");
  if (failsDeclaration(m, e, move)) return;
  m.attack(id, move.grant?.card ?? top(e), !!move.grant);
  if (move.borrowed) m.copyAttack(move.borrowed.source, move.borrowed.slot);
  if (move.powerKind)
    m.power(
      move.powerKind,
      move.borrowed?.slot ?? id,
      move.borrowed?.source ?? move.grant?.card ?? top(e),
      move.grant?.id,
    );
  m.window("A3");
  if (move.copyOpponentAttack || move.copyOwnBenchAttack)
    return m.request({
      kind: move.copyOwnBenchAttack ? "copy_bench_attack" : "copy_attack",
      move: id,
    });
  return executeMove(m, id, move);
}

export function copyAttack(m: Mutation, id: string, index: number) {
  const declared = executingAttack(m.s, id)?.declared;
  if (!declared) throw Error("missing declared attack");
  const { source, body } = copyableAttacks(m.s, declared)[index]!;
  if (body.powerKind === "vstar" || body.externalCheck)
    throw new Unresolved("copy_attack", [id, body.id]);
  if (body.powerKind) m.power(body.powerKind, body.id, source);
  m.copyAttack(source, body.id);
  return executeMove(m, id, body);
}

// A borrowed attack replaces the text, not the user or the A1 declaration.
function executeMove(m: Mutation, id: string, move: AttackSlotDefinition) {
  const s = m.s,
    target = other(s.current),
    e = s.players[s.current].active!;
  if (needsOpponentHandInspection(move)) m.inspectRivalHand();
  if (move.discardBefore && e.attachments.length) m.detach(e, 0);
  if (move.requiresSupporter && s.progress.supporter !== move.requiresSupporter)
    return finishAttack(m);
  if (move.failOnTails || move.coinDamageUntilTails || move.coinDamage) {
    const spec = move.coinDamage?.count ?? 1;
    const count =
      typeof spec === "number"
        ? spec
        : Math.max(
            0,
            evaluateValueExpr(
              s,
              { user: e, declared: executingAttack(s, id)!.declared, seat: s.current },
              spec,
            ),
          );
    if (count <= 0) return hit(m, id, move.damage);
    m.failure(id);
    m.beginCoins({ kind: "coins", count }, !!move.coinDamageUntilTails);
    if (!m.coins()) return;
    return afterCoin(m, id);
  }
  if (move.rpsDamage) return m.request({ kind: "rps", reward: "damage", move: id, round: 1 });
  m.window("A4");
  if (move.prizeOrEnergyDamage) {
    const { kind: mode, attribute } = move.prizeOrEnergyDamage;
    m.pushFrame([{ kind: "select_attack_resource", mode, attribute }], [top(e)], "A4");
    return resolve(m);
  }
  if (move.preDamageEffect) {
    m.pushFrame(move.preDamageEffect, [top(e)], "A4");
    return resolve(m);
  }
  if (move.preDamageSwitch) {
    if (!s.players[target].bench.length) return finishAttack(m);
    return m.request({
      kind: "switch",
      move: id,
      seat: move.preDamageSwitch === "self" ? s.current : target,
    });
  }
  hit(m, id);
}
export function afterCoin(m: Mutation, id: string) {
  m.failure();
  const group = m.s.progress.pendingCoin!;
  const flips = group.rounds[group.activeRoundIndex]!.flips;
  const move = executingAttack(m.s, id)!.body;
  const coinDamage = move.coinDamageUntilTails ?? move.coinDamage;
  if (coinDamage)
    return hit(m, id, move.damage + flips.filter((flip) => flip.adopted).length * coinDamage.per);
  if (!flips[0]!.adopted) return finishAttack(m);
  return hit(m, id);
}
export function hit(
  m: Mutation,
  id: string,
  base?: number,
  chosen: number[] = [],
  lostEnergy?: CardInstanceId[],
) {
  const s = m.s,
    target = other(s.current),
    e = s.players[s.current].active!,
    { declared, body: move } = executingAttack(s, id)!;
  if (s.window !== "A4") m.window("A4");
  // A discard feeding D1 happens once, before any target prompt. Resume with the frozen result.
  if (base === undefined && move.discardTopDamage)
    base = m.discardTopEnergyCount(move.discardTopDamage.count) * move.discardTopDamage.perEnergy;
  const { count, slots, damage: benchDamage } = damageTargets(s, { declared, body: move });
  chosen = move.benchDamageAll ? slots : chosen;
  if (chosen.length < count)
    return m.request({
      kind: "damage_target",
      move: id,
      ...(base === undefined ? {} : { base }),
      ...(chosen.length ? { chosen } : {}),
    });
  const applyDamage = () => {
    const batch: { seat: SeatId; trace: DamageCalculationTrace; receiver: InPlayEntityRecord }[] =
      [];
    const plan = (seat: SeatId, slot: number, damage: number) => {
      const receiver = board(s.players[seat])[slot]!;
      const bench = receiver !== s.players[seat].active;
      const user = pokemon(s, e),
        defender = pokemon(s, receiver);
      const weakness = queryEffectiveWeakness(s, receiver);
      const pierces = move.ignoreDefenderEffects && !bench && seat === target;
      const blocks = () =>
        !pierces &&
        (protectedTarget(s, receiver) ||
          modifierValues(s, seat, "prevent_attack_damage", receiver).length > 0 ||
          (bench && defender.ruleTags?.includes("tera")) ||
          (bench && seat === target && attackField(s, seat, "protect_bench_damage")) ||
          (receiver.protections?.preventAttackDamage ?? defender.protections?.preventAttackDamage));
      const blocked = blocks();
      batch.push({
        seat,
        trace: calculateDamage({
          base: damage,
          ...queryAttackDamageModifiers(s, e, receiver),
          ...(pierces ? { defender: 0 } : {}),
          ...(bench ? { bench: true } : {}),
          ...(blocked ? { prevented: true } : {}),
          ...(seat === target && !move.ignoreWeakness && weakness?.attribute === user.attribute
            ? { weakness: weakness.factor }
            : {}),
          ...(seat === target &&
          !move.ignoreResistance &&
          defender.resistance?.attribute === user.attribute
            ? { resistance: defender.resistance.amount }
            : {}),
        }),
        receiver,
      });
    };
    const damage = base ?? attackBaseDamage(s, e, move, declared);
    if (move.damageTarget) for (const slot of chosen) plan(target, slot, damage);
    else plan(target, 0, damage);
    if (benchDamage) for (const slot of chosen) plan(target, slot, benchDamage);
    if (move.selfBenchDamage)
      for (const i of s.players[s.current].bench.keys())
        plan(s.current, i + 1, move.selfBenchDamage);
    if (move.selfDamage) plan(s.current, 0, move.selfDamage);
    const prizeBonus = (receiver: InPlayEntityRecord) =>
      move.extraPrizeOnKnockout ??
      (move.extraPrizeOnTraitKnockout?.traits.some((t) =>
        pokemon(s, receiver).ruleTags?.includes(t),
      )
        ? move.extraPrizeOnTraitKnockout.count
        : move.extraPrizeOnBasicKnockout);
    for (const { seat, trace, receiver } of batch)
      m.damage(
        seat,
        trace,
        receiver,
        prizeBonus(receiver),
        !move.extraPrizeOnKnockout && !move.extraPrizeOnTraitKnockout,
      );
  };
  applyDamage();
  m.window("A5");
  if (lostEnergy?.length) m.removeBoardEnergy(lostEnergy, true);

  const extra = move.extraEnergyEffect;
  const bonus = extra && hasExtraEnergy(s, declared, extra.cost);
  const effects = [
    ...(bonus && extra.replace ? [] : (move.a5Effect ?? [])),
    ...(bonus ? extra.effect : []),
  ];
  if (effects.length) {
    m.pushFrame(effects, [top(s.players[s.current].active!)], "A6");
    resolve(m);
  } else finishAttack(m);
}
