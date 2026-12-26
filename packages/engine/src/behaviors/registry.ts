import type { AbilitySlotDefinition, CardDefinition, SeatId } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import type { Position, Action, InPlayEntityRecord } from "../state/model.js";
import { rewrite } from "./builtin/rewrite.js";
import { perfection } from "./builtin/perfection.js";
import { embraceBehavior } from "./builtin/embrace.js";
import { festival } from "./builtin/festival.js";
import { harmony } from "./builtin/harmony.js";
import type { CardBehavior, CardBehaviorSet, BorrowedSlot } from "./types.js";
import { board } from "../state/board.js";
import { readView, withBehaviorMutation } from "./view.js";

function compare(a: CardBehavior, b: CardBehavior) {
  return (a.priority ?? 0) - (b.priority ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// These five behaviors are frozen historical compatibility only. NEVER add a sixth
// card behavior under packages/engine/src/behaviors/builtin/; new behavior belongs in packages/rules.
export const BUILTIN_BEHAVIORS: readonly Readonly<CardBehavior>[] = Object.freeze(
  [rewrite, perfection, embraceBehavior, festival, harmony].sort(compare),
);

/** Snapshot the hooks and expose only a frozen read-only facade of the private sorted map.
 * Object.freeze(Map) alone does not prevent Map#set/delete/clear. */
export function createBehaviorSet(
  plugins: readonly CardBehavior[] = [],
  options?: { includeBuiltins?: boolean },
): CardBehaviorSet {
  const entries = [...(options?.includeBuiltins === false ? [] : BUILTIN_BEHAVIORS), ...plugins];
  const ids = new Set<string>();
  for (const { id, priority } of entries) {
    if (!id.trim() || ids.has(id)) throw Error("invalid or duplicate card behavior: " + id);
    if (priority !== undefined && !Number.isFinite(priority))
      throw Error("invalid card behavior priority: " + id);
    ids.add(id);
  }
  const map = new Map(
    entries.sort(compare).map((behavior) => [behavior.id, Object.freeze({ ...behavior })]),
  );
  const set: CardBehaviorSet = {
    size: map.size,
    get: (id) => map.get(id),
    has: (id) => map.has(id),
    keys: () => map.keys(),
    values: () => map.values(),
    entries: () => map.entries(),
    [Symbol.iterator]: () => map.entries(),
    forEach: (fn, thisArg) => map.forEach((value, key) => fn.call(thisArg, value, key, set)),
  };
  return Object.freeze(set);
}

export const BUILTIN_BEHAVIOR_SET = createBehaviorSet();

export function getCardBehavior(id: string, behaviors = BUILTIN_BEHAVIOR_SET): CardBehavior {
  const entry = behaviors.get(id);
  if (!entry) throw Error("unregistered card behavior: " + id);
  return entry;
}
export function listCardBehaviors(behaviors = BUILTIN_BEHAVIOR_SET): CardBehavior[] {
  return [...behaviors.values()];
}

export function activeBehaviorIds(
  abilities: readonly AbilitySlotDefinition[],
  behaviors = BUILTIN_BEHAVIOR_SET,
): string[] {
  const ids = new Set<string>();
  for (const a of abilities) {
    if (a.behavior !== undefined) ids.add(getCardBehavior(a.behavior, behaviors).id);
    if (a.rule && behaviors.has(a.rule)) ids.add(a.rule);
  }
  return [...behaviors.keys()].filter((id) => ids.has(id));
}
function enabled(s: Position, abilities: readonly AbilitySlotDefinition[], only?: string) {
  const ids = activeBehaviorIds(abilities, s.behaviors);
  return ids.filter((id) => !only || only === id).map((id) => getCardBehavior(id, s.behaviors));
}

export function applyBehaviorCardRewrites(
  s: Position,
  seat: SeatId,
  def: CardDefinition,
  abilities: readonly AbilitySlotDefinition[],
) {
  let current = def;
  for (const { rewriteCard } of enabled(s, abilities)) {
    if (!rewriteCard) continue;
    const v = readView({ s, current });
    const next = rewriteCard(v.s, seat, v.current);
    if (next !== v.current) current = next;
  }
  return current;
}
export function collectBehaviorExtraAttacks(
  s: Position,
  e: InPlayEntityRecord,
  abilities: readonly AbilitySlotDefinition[],
  only?: string,
) {
  const v = readView({ s, e });
  return enabled(s, abilities, only).flatMap((b) => b.extraAttacks?.(v.s, v.e) ?? []);
}
/** Eligibility was checked at declaration. Resolve the frozen source even after suppression changes. */
export function resolveBehaviorBorrowedAttack(s: Position, id: string, copied: BorrowedSlot) {
  const v = readView({ s, copied });
  for (const b of (s.behaviors ?? BUILTIN_BEHAVIOR_SET).values()) {
    const move = b.resolveBorrowedAttack?.(v.s, id, v.copied);
    if (move) return move;
  }
}
export function collectBehaviorMainActions(
  s: Position,
  seat: SeatId,
  ctx: { handPlayLocked: boolean; remainingHP: (e: InPlayEntityRecord) => number },
  abilities: readonly AbilitySlotDefinition[],
  only?: string,
): Action[] {
  const v = readView(s);
  // The read-only hook receives proxies. Query HP with the canonical entity, not the proxy.
  const context = {
    ...ctx,
    remainingHP: (entity: InPlayEntityRecord) => {
      const host = Object.values(s.players)
        .flatMap(board)
        .find((e) => e.id === entity.id);
      if (!host) throw Error("missing behavior HP target");
      return ctx.remainingHP(host);
    },
  };
  return enabled(s, abilities, only).flatMap((b) => b.legalMainActions?.(v, seat, context) ?? []);
}
export function executeBehaviorMainAction(
  m: Mutation,
  seat: SeatId,
  action: Action,
  abilities: readonly AbilitySlotDefinition[],
  afterEffect: () => void,
) {
  const v = readView({ s: m.s, action });
  return enabled(m.s, abilities).some((b) => {
    if (!b.executeMainAction) return false;
    return withBehaviorMutation(m, (mut, duringHook) =>
      b.executeMainAction!(
        { m: mut, s: v.s, seat, afterEffect: () => duringHook(afterEffect) },
        v.action,
      ),
    );
  });
}
export function canBehaviorAttackAgain(
  s: Position,
  e: InPlayEntityRecord,
  abilities: readonly AbilitySlotDefinition[],
) {
  const v = readView({ s, e });
  return enabled(s, abilities).some((b) => b.canAttackAgain?.(v.s, v.e));
}
