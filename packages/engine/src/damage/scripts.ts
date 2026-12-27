import { matchesCardPredicate } from "../domain/predicate.js";
import { pokemon } from "../state/board.js";
import { collectActiveScripts } from "../behaviors/active.js";
import type { AttackContext, DamageWindow } from "../behaviors/hooks.js";
import { readView } from "../behaviors/view.js";
import { Unresolved } from "../domain/unresolved.js";
import type { Position } from "../state/model.js";

/** Resolve penetration for this damage recipient using only currently effective scripts. */
export function damagePierces(s: Position, ctx: AttackContext, bench: boolean) {
  if (ctx.move.ignore?.defenderEffects) return true;
  return collectActiveScripts(s, "onQueryDamagePierce", ctx.move).some(
    ({ script, source }) =>
      ["board", "attachment", "stadium", "attack"].includes(source.zone) &&
      script.onQueryDamagePierce!(readView({ ...source, ...ctx, bench })) === true,
  );
}

export function damageQuery(s: Position, ctx: AttackContext, pierces: boolean) {
  const hooks = collectActiveScripts(s, "onQueryDamage", ctx.move);
  if (!hooks.length) return;
  return (step: DamageWindow, amount: number) => {
    let delta = 0;
    let prevent = false;
    for (const { script, source } of hooks) {
      if (pierces && source.seat !== s.current && (step === "D5" || step === "D6")) continue;
      const change = script.onQueryDamage!(
        readView({ ...source, ...ctx, step, amount: Math.max(0, amount + delta) }),
      );
      delta += change?.delta ?? 0;
      if (change?.prevent) prevent = true;
    }
    return { delta, prevent };
  };
}

export function extraPrizes(s: Position, ctx: AttackContext): number {
  const bonus = ctx.move.prizeBonus;
  const qualifies =
    bonus &&
    (!bonus.where || matchesCardPredicate(pokemon(s, ctx.defender), bonus.where, ctx.defender));
  let count = qualifies ? bonus.count : 0;
  for (const { script, source } of collectActiveScripts(s, "onQueryExtraPrizes", ctx.move)) {
    const n = script.onQueryExtraPrizes!(readView({ ...source, ...ctx }));
    if (!Number.isSafeInteger(n) || n < 0 || n > 6)
      throw new Unresolved("invalid prize adjustment", [script.id]);
    count += n;
  }
  return count;
}
