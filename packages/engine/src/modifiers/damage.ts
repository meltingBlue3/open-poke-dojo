import type { AttackSlotDefinition } from "../domain/content.js";
import { compileLegacyDamageBonus, evaluateValueExpr } from "../domain/expr.js";
import { ownerOf, sum, delta, values } from "./active.js";
import { queryStaticDamageOut, queryStaticDamageIn } from "./static.js";
import type { MatchState as S, InPlayEntityRecord as E } from "../state/model.js";
export function attackBaseDamage(
  s: S,
  user: E,
  move: AttackSlotDefinition,
  declared: AttackSlotDefinition,
) {
  if (!move.damageExpr && !move.damageBonus) return move.damage;
  const ctx = { seat: ownerOf(s, user), user, declared };
  if (move.damageExpr) return move.damage + evaluateValueExpr(s, ctx, move.damageExpr);
  return evaluateValueExpr(s, ctx, compileLegacyDamageBonus(move.damage, move.damageBonus!));
}
export function queryAttackDamageModifiers(s: S, user: E, target: E) {
  const seat = ownerOf(s, user);
  return {
    attacker:
      seat !== ownerOf(s, target)
        ? sum(values(s, seat, "damage_out", user, undefined, target)) +
          queryStaticDamageOut(s, user, target)
        : 0,
    defender: delta(s, target, "damage_in") + queryStaticDamageIn(s, user, target),
  };
}
