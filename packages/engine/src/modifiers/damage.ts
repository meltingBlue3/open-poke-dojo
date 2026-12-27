import type { AttackSlotDefinition } from "../domain/content.js";
import { evaluateValueExpr } from "../domain/expr.js";
import { ownerOf, sum, values } from "./active.js";
import { queryStaticDamageOut, queryStaticDamageIn } from "./static.js";
import type { Position as S, InPlayEntityRecord as E } from "../state/model.js";
export function attackBaseDamage(
  s: S,
  user: E,
  move: AttackSlotDefinition,
  declared: AttackSlotDefinition,
) {
  if (!move.damageExpr) return move.damage;
  const ctx = { seat: ownerOf(s, user), user, declared };
  return move.damage + evaluateValueExpr(s, ctx, move.damageExpr);
}
export function queryAttackDamageModifiers(s: S, user: E, target: E) {
  const seat = ownerOf(s, user);
  return {
    attacker:
      seat !== ownerOf(s, target)
        ? sum(values(s, seat, "damage_out", user, undefined, target)) +
          queryStaticDamageOut(s, user, target)
        : 0,
    defender:
      sum(values(s, ownerOf(s, target), "damage_in", target, undefined, undefined, user)) +
      queryStaticDamageIn(s, user, target),
  };
}
