import { protectedTarget } from "../modifiers/rules.js";
import { attacks, queryAttackDamageModifiers } from "../modifiers/index.js";
import { checkpoint } from "../checkpoints/knockout.js";
import { other } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import { pokemon } from "../state/queries.js";
import { calculateDamage } from "../damage/pipeline.js";
import { resolve, finishAttack } from "../effects/interpreter.js";
import { top } from "../state/queries.js";
export function attack(m: Mutation, id: string) {
  const s = m.s,
    target = other(s.current);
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
  if (move.discardBefore) m.detach(e, 0);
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
export function hit(m: Mutation, id: string, base?: number) {
  const s = m.s,
    target = other(s.current),
    e = s.players[s.current].active!,
    move = attacks(s, e).find((a) => a.id === id)!;
  if (s.window !== "A4") m.window("A4");
  const blocked = protectedTarget(s, s.players[target].active!);
  const user = pokemon(s, s.players[s.current].active!),
    defender = pokemon(s, s.players[target].active!);

  m.damage(
    target,
    calculateDamage({
      base: base ?? move.damage,
      ...queryAttackDamageModifiers(s, e, s.players[target].active!),
      ...(blocked ||
      (s.players[target].active!.protections?.preventAttackDamage ??
        defender.protections?.preventAttackDamage)
        ? { prevented: true }
        : {}),
      ...(defender.weakness?.attribute === user.attribute
        ? { weakness: defender.weakness.factor }
        : {}),
      ...(defender.resistance?.attribute === user.attribute
        ? { resistance: defender.resistance.amount }
        : {}),
    }),
  );
  m.window("A5");

  if (move.a5Effect) {
    m.pushFrame(move.a5Effect, [top(s.players[s.current].active!)], "A6");
    resolve(m);
  } else finishAttack(m);
}
