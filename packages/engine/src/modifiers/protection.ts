import type { DiscardDestination } from "../behaviors/hooks.js";
import type { CardInstanceId } from "../domain/identity.js";
import { knockoutEnergySource, turnEndSource } from "../damage/responses.js";
import { collectActiveScripts } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import type { SeatId } from "../domain/content.js";
import type { ConditionSpec } from "../conditions/index.js";
import type { InPlayEntityRecord, Position } from "../state/model.js";
import { board, definition, pokemon } from "../state/queries.js";
import { protectedTarget } from "./rules.js";
import { ownerOf, protectsFromAbility } from "./active.js";
import { queryStaticConditionImmunity } from "./static.js";

export type EffectSource = "attack" | "ability" | "trainer" | "rule";
export interface TargetCause {
  source?: EffectSource;
  controller?: SeatId;
  switching?: boolean;
  condition?: ConditionSpec["kind"];
}

export function canLeaveDiscard(
  s: Position,
  candidate: CardInstanceId,
  to: DiscardDestination,
  cause?: EffectSource,
) {
  const actor = s.stack.at(-1)?.controller ?? s.current;
  return !collectActiveScripts(s, "canLeaveDiscard").some(
    ({ source, script }) =>
      script.canLeaveDiscard!(
        readView({ ...source, actor, candidate, to, cause: cause ?? effectSource(s, actor) }),
      ) === false,
  );
}
/** Borrowing preserves the source card in the frame. Classify the text being resolved. */
function effectSource(s: Position, controller: SeatId): EffectSource {
  if (s.window === "A4" || s.window === "A5") return "attack";
  if (s.progress.borrowed) return "trainer";
  const frame = s.stack.at(-1);
  const end = frame && turnEndSource(s, frame);
  if (end) return end.ability ? "ability" : "trainer";
  const response = frame && knockoutEnergySource(s, frame);
  if (response) return response.source.ability ? "ability" : "trainer";
  const sources = frame?.sourceCards ?? [];
  if (
    (s.window === "M" || !!s.stack[0]?.reaction) &&
    sources.some((card) => {
      const d = definition(s, card);
      return (
        d.category === "pokemon" ||
        (!!d.grant &&
          board(s.players[controller]).some((e) => e.attachments.some((a) => a.card === card)))
      );
    })
  )
    return "ability";
  if (
    s.staging.some((item) => item.purpose === "in_use_trainer") ||
    sources.some((card) => definition(s, card).category === "trainer")
  )
    return "trainer";
  return "rule";
}

/** Target eligibility is read-only, so prompts and execution can use the same check.
 * Costs, rule removals and D1–D6 attack damage have their own resolution paths.
 */
export function canAffectTarget(
  { s }: { readonly s: Position },
  target: InPlayEntityRecord,
  cause: TargetCause = {},
) {
  const card = pokemon(s, target);
  // Per-entity overrides take precedence over the printed protection, including false.
  const protection = { ...card.protections, ...target.protections };
  if (cause.switching && protection.preventSwitch) return false;
  if (
    cause.condition &&
    (card.immuneConditions || queryStaticConditionImmunity(s, target, cause.condition))
  )
    return false;
  const controller = cause.controller ?? s.stack.at(-1)?.controller ?? s.current;
  switch (cause.source ?? effectSource(s, controller)) {
    case "attack":
      if (ownerOf(s, target) === controller) return true;
      if (protectedTarget(s, target) || protection.preventAttackEffects) return false;
      return !collectActiveScripts(s, "onQueryAttackEffectProtection").some(({ source, script }) =>
        script.onQueryAttackEffectProtection!(readView({ ...source, target })),
      );
    case "ability":
      return !protectsFromAbility(s, target, controller);
    case "trainer":
      return !protection.preventTrainerEffects;
    case "rule":
      return true;
  }
}
