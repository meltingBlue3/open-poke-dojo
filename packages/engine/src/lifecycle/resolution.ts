import { damagePierces, damageQuery, extraPrizes } from "../damage/scripts.js";
import { type EngineTx, attachmentOps, combatOps, flowOps } from "../effects/operations.js";
import {
  executingAttack,
  damageTargets,
  protectedTarget,
  hasExtraEnergy,
} from "../modifiers/rules.js";
import {
  queryEffectiveWeakness,
  values as modifierValues,
  attackBaseDamage,
  queryAttackDamageModifiers,
} from "../modifiers/index.js";
import { checkpoint, finishEndTurn, finishKnockouts } from "./turn.js";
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
      return finishKnockouts(tx);
    case "Z":
      return finishEndTurn(tx);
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
  const count = resource?.preDamageCount;
  if (resource && count)
    return hit(
      tx,
      declaration.attack,
      resource.damage + (f.locals[count.step]?.actualCount ?? 0) * count.per,
      [],
      count.removeAfter ? f.locals[count.step]?.selectedCards : undefined,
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
  const { count, slots, damage: benchDamage } = damageTargets(s, { declared, body: move });
  chosen = move.targets && "all" in move.targets && move.targets.all ? slots : chosen;
  if (chosen.length < count)
    return flowOps.request(tx, {
      kind: "damage_target",
      move: id,
      ...(base === undefined ? {} : { base }),
      ...(chosen.length ? { chosen } : {}),
    });
  const applyDamage = () => {
    const batch: {
      seat: SeatId;
      prizes: number;
      trace: DamageCalculationTrace;
      receiver: InPlayEntityRecord;
    }[] = [];
    const plan = (seat: SeatId, slot: number, damage: number) => {
      const receiver = board(s.players[seat])[slot]!;
      const bench = receiver !== s.players[seat].active;
      const user = pokemon(s, e),
        defender = pokemon(s, receiver);
      const weakness = queryEffectiveWeakness(s, receiver);
      const ctx = { user: e, defender: receiver, move };
      const pierces = seat === target && damagePierces(s, ctx, bench);
      const blocks = () =>
        !pierces &&
        (protectedTarget(s, receiver) ||
          modifierValues(s, seat, "prevent_attack_damage", receiver, undefined, undefined, e)
            .length > 0 ||
          (bench && defender.ruleTags?.includes("tera")) ||
          (receiver.protections?.preventAttackDamage ?? defender.protections?.preventAttackDamage));
      const blocked = blocks();
      const prizes = seat === target ? extraPrizes(s, ctx) : 0;
      batch.push({
        seat,
        trace: calculateDamage(
          {
            base: damage,
            ...queryAttackDamageModifiers(s, e, receiver),
            ...(pierces ? { defender: 0 } : {}),
            ...(bench ? { bench: true } : {}),
            ...(blocked ? { prevented: true } : {}),
            ...(seat === target && !move.ignore?.weakness && weakness?.attribute === user.attribute
              ? { weakness: weakness.factor }
              : {}),
            ...(seat === target &&
            !move.ignore?.resistance &&
            defender.resistance?.attribute === user.attribute
              ? { resistance: defender.resistance.amount }
              : {}),
          },
          damageQuery(s, ctx, !!pierces),
        ),
        receiver,
        prizes,
      });
    };
    const damage = base ?? attackBaseDamage(s, e, move, declared);
    if (move.targets && "zone" in move.targets)
      for (const slot of chosen) plan(target, slot, damage);
    else plan(target, 0, damage);
    if (benchDamage) for (const slot of chosen) plan(target, slot, benchDamage);
    if (move.recoil?.bench)
      for (const i of s.players[s.current].bench.keys()) plan(s.current, i + 1, move.recoil?.bench);
    if (move.recoil?.user) plan(s.current, 0, move.recoil?.user);
    for (const { seat, trace, receiver, prizes } of batch)
      combatOps.damage(tx, seat, trace, receiver, prizes);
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
