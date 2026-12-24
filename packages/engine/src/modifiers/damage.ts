import type { AttackSlotDefinition } from "../domain/content.js";
import { compileLegacyDamageBonus, evaluateValueExpr } from "../domain/expr.js";
import { board, pokemon, definition } from "../state/board.js";
import { ownerOf, sum, delta, values, effectiveTools } from "./active.js";
import { queryEffectiveAbilities } from "./abilities.js";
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
  const seat = ownerOf(s, target);
  const opponentAttack = ownerOf(s, user) !== seat;
  const traits = pokemon(s, target).ruleTags;
  const used = new Set<string>();
  let reduction = queryEffectiveAbilities(s, target).reduce(
    (sum, a) =>
      sum + (a.damageReduction && "selfOnly" in a.damageReduction ? a.damageReduction.amount : 0),
    0,
  );
  if (opponentAttack) {
    for (const host of board(s.players[seat])) {
      for (const ability of queryEffectiveAbilities(s, host)) {
        const aura = ability.damageReduction;
        if (
          !aura ||
          !("trait" in aura) ||
          !traits?.includes(aura.trait) ||
          (aura.nonStacking && used.has(ability.id))
        )
          continue;
        used.add(ability.id);
        reduction += aura.amount;
      }
    }
  }
  return {
    attacker: opponentAttack
      ? sum(values(s, ownerOf(s, user), "damage_out", user, undefined, target)) +
        (s.players[seat].active === target
          ? board(s.players[ownerOf(s, user)]).reduce(
              (total, ally) =>
                total +
                queryEffectiveAbilities(s, ally).reduce(
                  (subtotal, a) =>
                    subtotal +
                    (a.damageAura?.attribute === pokemon(s, user).attribute
                      ? a.damageAura.amount
                      : 0),
                  0,
                ),
              0,
            )
          : 0) +
        (s.players[seat].active === target && traits
          ? effectiveTools(s, user).reduce((n, a) => {
              const tool = definition(s, a.card);
              const traitBonus = tool.damageToActiveTraits;
              const v = traits.some((t) => ["V", "VSTAR", "VMAX", "V-UNION"].includes(t));
              return (
                n +
                (v ? (tool.damageToActiveV ?? 0) : 0) +
                (traitBonus && traits.some((t) => traitBonus.traits.includes(t))
                  ? traitBonus.amount
                  : 0)
              );
            }, 0)
          : 0)
      : 0,
    defender: delta(s, target, "damage_in") - reduction,
  };
}
