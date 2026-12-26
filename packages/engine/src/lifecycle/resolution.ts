import {
  type EngineTx,
  attachmentOps,
  combatOps,
  flowOps,
  zonesOps,
} from "../effects/operations.js";
import {
  executingAttack,
  damageTargets,
  protectedTarget,
  field as attackField,
  hasExtraEnergy,
} from "../modifiers/rules.js";
import {
  queryEffectiveWeakness,
  values as modifierValues,
  attackBaseDamage,
  queryAttackDamageModifiers,
} from "../modifiers/index.js";
import { checkpoint, endTurn } from "./turn.js";
import { other, type SeatId } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { Decision, InPlayEntityRecord } from "../state/model.js";
import { board, pokemon, top } from "../state/queries.js";
import { calculateDamage, type DamageCalculationTrace } from "../damage/pipeline.js";
import { runFrames } from "../effects/interpreter.js";
import type { ResolutionFrame } from "../resolution/frame.js";

export function resolve(tx: EngineTx, answer?: Decision): void {
  const f = runFrames(tx, answer);
  if (!f) return;
  switch (f.returnTarget) {
    case "A4":
      return finishPreDamage(tx, f);
    case "A6":
    case "A7":
      return finishAttack(tx);
    case "checkpoint":
      return checkpoint(tx);
    case "Z":
      return endTurn(tx);
    case "M":
      flowOps.effectCheckpoint(tx);
      return checkpoint(tx);
  }
}

function finishPreDamage(tx: EngineTx, f: ResolutionFrame) {
  const s = tx.s;
  const declaration = s.progress.strike;
  if (!declaration) throw Error("missing pre-damage declaration");
  const resource = executingAttack(s, declaration.attack)?.body;
  if (resource?.prizeOrEnergyDamage) {
    const selected = f.locals[0];
    return hit(
      tx,
      declaration.attack,
      resource.damage + (selected?.actualCount ?? 0) * resource.prizeOrEnergyDamage.per,
      [],
      resource.prizeOrEnergyDamage.kind === "lost_board_energy"
        ? selected?.selectedCards
        : undefined,
    );
  }
  const count = resource?.preDamageCount;
  if (resource && count)
    return hit(
      tx,
      declaration.attack,
      resource.damage + (f.locals[count.step]?.actualCount ?? 0) * count.per,
    );
  return hit(tx, declaration.attack);
}

export function hit(
  tx: EngineTx,
  id: string,
  base?: number,
  chosen: number[] = [],
  lostEnergy?: CardInstanceId[],
) {
  const s = tx.s,
    target = other(s.current),
    e = s.players[s.current].active!,
    { declared, body: move } = executingAttack(s, id)!;
  if (s.window !== "A4") flowOps.setWindow(tx, "A4");
  // A discard feeding D1 happens once, before any target prompt. Resume with the frozen result.
  if (base === undefined && move.discardTopDamage)
    base =
      zonesOps.discardTopEnergyCount(tx, move.discardTopDamage.count) *
      move.discardTopDamage.perEnergy;
  const { count, slots, damage: benchDamage } = damageTargets(s, { declared, body: move });
  chosen = move.benchDamageAll ? slots : chosen;
  if (chosen.length < count)
    return flowOps.request(tx, {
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
      combatOps.damage(
        tx,
        seat,
        trace,
        receiver,
        prizeBonus(receiver),
        !move.extraPrizeOnKnockout && !move.extraPrizeOnTraitKnockout,
      );
  };
  applyDamage();
  flowOps.setWindow(tx, "A5");
  if (lostEnergy?.length) attachmentOps.removeBoardEnergy(tx, lostEnergy, true);

  const extra = move.extraEnergyEffect;
  const bonus = extra && hasExtraEnergy(s, declared, extra.cost);
  const effects = [
    ...(bonus && extra.replace ? [] : (move.a5Effect ?? [])),
    ...(bonus ? extra.effect : []),
  ];
  if (effects.length) {
    flowOps.pushFrame(tx, effects, [top(s.players[s.current].active!)], "A6");
    resolve(tx);
  } else finishAttack(tx);
}

export function finishAttack(tx: EngineTx) {
  if (tx.s.window !== "A6") {
    combatOps.finishDamage(tx);
    const s = tx.s;
    const attacker = board(s.players[s.current]).find((e) => e.id === s.progress.strike?.user);
    const counters = s.progress.strike?.retaliationCounters;
    if (attacker && counters) combatOps.countersOn(tx, s.current, attacker, counters);
    if ((tx.s.progress.damageResponses?.length ?? 0) > 1)
      return flowOps.request(tx, { kind: "damage_response_order" });
  }
  if (combatOps.nextDamageResponse(tx)) return resolve(tx);
  flowOps.setWindow(tx, "A7");
  checkpoint(tx);
}
