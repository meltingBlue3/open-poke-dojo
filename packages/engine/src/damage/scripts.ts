import { matchesCardPredicate } from "../domain/predicate.js";
import { pokemon } from "../state/board.js";
import { collectActiveScripts } from "../behaviors/active.js";
import type { AttackContext, DamageWindow } from "../behaviors/hooks.js";
import { readView } from "../behaviors/view.js";
import { Unresolved } from "../domain/unresolved.js";
import type { Position } from "../state/model.js";
import type { SeatId } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import { queryEffectiveWeakness, values, queryAttackDamageModifiers } from "../modifiers/index.js";
import { protectedTarget } from "../modifiers/rules.js";
import { calculateDamage } from "./pipeline.js";

function prevented(
  s: Position,
  seat: SeatId,
  { user, defender: receiver }: AttackContext,
  bench: boolean,
) {
  const defender = pokemon(s, receiver);
  return (
    protectedTarget(s, receiver) ||
    values(s, seat, "prevent_attack_damage", receiver, undefined, undefined, user).length > 0 ||
    (bench && defender.ruleTags?.includes("tera")) ||
    (receiver.protections?.preventAttackDamage ?? defender.protections?.preventAttackDamage)
  );
}

/** A4 plans every recipient before writing the batch. A5 uses the board at actual payment. */
export function planAttackDamage(s: Position, seat: SeatId, ctx: AttackContext, base: number) {
  const { user, defender: receiver, move } = ctx;
  const bench = receiver !== s.players[seat].active;
  const opponent = seat !== s.current;
  const attribute = pokemon(s, user).attribute;
  const defender = pokemon(s, receiver);
  const weakness = queryEffectiveWeakness(s, receiver);
  const pierces = opponent && damagePierces(s, ctx, bench);
  const blocked = !pierces && prevented(s, seat, ctx, bench);
  const prizes = opponent ? extraPrizes(s, ctx) : 0;
  const trace = calculateDamage(
    {
      base,
      ...queryAttackDamageModifiers(s, user, receiver),
      ...(pierces ? { defender: 0 } : {}),
      ...(bench ? { bench: true } : {}),
      ...(blocked ? { prevented: true } : {}),
      ...(opponent && !move.ignore?.weakness && weakness?.attribute === attribute
        ? { weakness: weakness.factor }
        : {}),
      ...(opponent && !move.ignore?.resistance && defender.resistance?.attribute === attribute
        ? { resistance: defender.resistance.amount }
        : {}),
    },
    damageQuery(s, ctx, pierces),
  );
  return { seat, trace, receiver, prizes };
}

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
  const defense = pierces
    ? hooks.filter(({ source }) => source.seat === s.current && source.zone !== "stadium")
    : hooks;
  return (step: DamageWindow, amount: number) => {
    let delta = 0;
    let prevent = false;
    const consumedAttachments: CardInstanceId[] = [];
    for (const { script, source } of step === "D5" || step === "D6" ? defense : hooks) {
      const current = Math.max(0, amount + delta);
      const change = script.onQueryDamage!(readView({ ...source, ...ctx, step, amount: current }));
      const adjustment = change?.delta ?? 0;
      if (change?.prevent) prevent = true;
      if (change?.consumeAttachment !== undefined) {
        if (
          change.consumeAttachment !== true ||
          step !== "D5" ||
          source.zone !== "attachment" ||
          source.host !== ctx.defender ||
          !Number.isSafeInteger(adjustment) ||
          adjustment % 10 ||
          adjustment >= 0
        )
          throw new Unresolved("invalid damage consumption", [script.id]);
        if (!current || pierces) continue;
        consumedAttachments.push(source.card);
      }
      delta += adjustment;
    }
    return { delta, prevent, consumedAttachments };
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
