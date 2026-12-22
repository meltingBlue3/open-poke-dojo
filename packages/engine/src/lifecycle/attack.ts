import {
  copyableAttacks,
  executingAttack,
  protectedTarget,
  Unresolved,
} from "../modifiers/rules.js";
import {
  attacks,
  attackBaseDamage,
  queryAttackDamageModifiers,
  queryEffectiveWeakness,
} from "../modifiers/index.js";
import { checkpoint } from "../checkpoints/knockout.js";
import { other, type AttackSlotDefinition } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import { board, pokemon, top } from "../state/queries.js";
import { calculateDamage } from "../damage/pipeline.js";
import { resolve, finishAttack } from "../effects/interpreter.js";
export function attack(m: Mutation, id: string) {
  const s = m.s;
  m.window("A1");
  m.window("A2");
  const e = s.players[s.current].active!,
    move = attacks(s, e).find((a) => a.id === id),
    x = e.conditions.exclusive;
  if (!move) throw Error("invalid attack slot");
  const failed = move.externalCheck && !m.flip("external");
  if (failed || (x?.kind === "confusion" && !m.flip("confusion"))) {
    if (!failed && x?.kind === "confusion") {
      if (s.config.rules.granular)
        return m.pause({ kind: "confusion", target: e.id, count: x.selfDamageCounters });
      m.counters(s.current, x.selfDamageCounters);
    }
    m.closeChain();
    m.window("A7");
    return checkpoint(m);
  }
  m.strike(!!move.grant);
  m.attack(id);
  if (move.powerKind) m.power(move.powerKind, id, move.grant?.card ?? top(e), move.grant?.id);
  m.window("A3");
  if (move.copyOpponentAttack) return m.request({ kind: "copy_attack", move: id });
  return executeMove(m, id, move);
}

export function copyAttack(m: Mutation, id: string, index: number) {
  const move = copyableAttacks(m.s)[index]!;
  if (move.powerKind || move.externalCheck) throw new Unresolved("copy_attack", [id, move.id]);
  m.copyAttack(move.id);
  return executeMove(m, id, move);
}

// A borrowed attack replaces the text, not the user or the A1 declaration.
function executeMove(m: Mutation, id: string, move: AttackSlotDefinition) {
  const s = m.s,
    target = other(s.current),
    e = s.players[s.current].active!;
  if (move.discardBefore && e.attachments.length) m.detach(e, 0);
  if (move.requiresSupporter && s.progress.supporter !== move.requiresSupporter)
    return finishAttack(m);
  if (move.failOnTails) {
    m.failure(id);
    m.beginCoins({ kind: "coins", count: 1 });
    if (!m.coins()) return;
    return afterCoin(m, id);
  }
  if (move.rpsDamage) return m.request({ kind: "rps", reward: "damage", move: id, round: 1 });
  m.window("A4");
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
  const group = m.s.progress.coins.at(-1)!;
  if (!group.rounds[group.activeRoundIndex]!.flips[0]!.adopted) return finishAttack(m);
  return hit(m, id);
}
export function hit(m: Mutation, id: string, base?: number, index?: number) {
  const s = m.s,
    target = other(s.current),
    e = s.players[s.current].active!,
    { declared, body: move } = executingAttack(s, id)!;
  if (s.window !== "A4") m.window("A4");
  if (
    (move.damageTarget === "any_opponent" ||
      (move.benchDamage && s.players[target].bench.length)) &&
    index === undefined
  )
    return m.request({ kind: "damage_target", move: id, ...(base === undefined ? {} : { base }) });
  const deal = (slot: number, damage: number) => {
    const receiver = board(s.players[target])[slot]!;
    const bench = receiver !== s.players[target].active;
    const user = pokemon(s, e),
      defender = pokemon(s, receiver);
    const weakness = queryEffectiveWeakness(s, receiver);
    const blocked =
      protectedTarget(s, receiver) ||
      (bench && defender.ruleTags?.includes("tera")) ||
      (receiver.protections?.preventAttackDamage ?? defender.protections?.preventAttackDamage);
    m.damage(
      target,
      calculateDamage({
        base: damage,
        ...queryAttackDamageModifiers(s, e, receiver),
        ...(bench ? { bench: true } : {}),
        ...(blocked ? { prevented: true } : {}),
        ...(weakness?.attribute === user.attribute ? { weakness: weakness.factor } : {}),
        ...(defender.resistance?.attribute === user.attribute
          ? { resistance: defender.resistance.amount }
          : {}),
      }),
      receiver,
    );
  };
  deal(move.benchDamage ? 0 : (index ?? 0), base ?? attackBaseDamage(s, e, move, declared));
  if (move.benchDamage && index !== undefined) deal(index, move.benchDamage);
  m.window("A5");

  if (move.a5Effect) {
    m.pushFrame(move.a5Effect, [top(s.players[s.current].active!)], "A6");
    resolve(m);
  } else finishAttack(m);
}
