import type { AbilitySlotDefinition, CardDefinition, SeatId } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import type { MatchState, Action, InPlayEntityRecord } from "../state/model.js";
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
  [rewrite, perfection, embraceBehavior, festival, harmony]
    .map((behavior) => Object.freeze({ ...behavior }))
    .sort(compare),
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

let defaultBehaviors = createBehaviorSet();
let activeBehaviors: CardBehaviorSet | undefined;
export function currentBehaviorSet(fallback = defaultBehaviors): CardBehaviorSet {
  return activeBehaviors ?? fallback;
}

/** Synchronous only; never retain an active set across an asynchronous boundary. */
export function withBehaviorSet<T>(behaviors: CardBehaviorSet, fn: () => T): T {
  const previous = activeBehaviors;
  activeBehaviors = behaviors;
  try {
    return fn();
  } finally {
    activeBehaviors = previous;
  }
}

export function registerCardBehavior(behavior: CardBehavior): () => void {
  const id = behavior.id;
  defaultBehaviors = createBehaviorSet([...defaultBehaviors.values(), behavior], {
    includeBuiltins: false,
  });
  let registered = true;
  return () => {
    if (registered)
      defaultBehaviors = createBehaviorSet(
        [...defaultBehaviors.values()].filter((b) => b.id !== id),
        { includeBuiltins: false },
      );
    registered = false;
  };
}
export function getCardBehavior(id: string): CardBehavior {
  const entry = currentBehaviorSet().get(id);
  if (!entry) throw Error("unregistered card behavior: " + id);
  return entry;
}
export function listCardBehaviors(): CardBehavior[] {
  return [...currentBehaviorSet().values()];
}

export function activeBehaviorIds(abilities: readonly AbilitySlotDefinition[]): string[] {
  const ids = new Set<string>();
  const behaviors = currentBehaviorSet();
  for (const a of abilities) {
    if (a.behavior !== undefined) ids.add(getCardBehavior(a.behavior).id);
    if (a.rule && behaviors.has(a.rule)) ids.add(a.rule);
  }
  return [...behaviors.keys()].filter((id) => ids.has(id));
}
function enabled(abilities: readonly AbilitySlotDefinition[], only?: string) {
  const ids = activeBehaviorIds(abilities);
  return ids.filter((id) => !only || only === id).map(getCardBehavior);
}

export function applyBehaviorCardRewrites(
  s: MatchState,
  seat: SeatId,
  def: CardDefinition,
  abilities: readonly AbilitySlotDefinition[],
) {
  let current = def;
  for (const { rewriteCard } of enabled(abilities)) {
    if (!rewriteCard) continue;
    const v = readView({ s, current });
    const next = rewriteCard(v.s, seat, v.current);
    if (next !== v.current) current = next;
  }
  return current;
}
export function collectBehaviorExtraAttacks(
  s: MatchState,
  e: InPlayEntityRecord,
  abilities: readonly AbilitySlotDefinition[],
  only?: string,
) {
  const v = readView({ s, e });
  return enabled(abilities, only).flatMap((b) => b.extraAttacks?.(v.s, v.e) ?? []);
}
/** Eligibility was checked at declaration. Resolve the frozen source even after suppression changes. */
export function resolveBehaviorBorrowedAttack(s: MatchState, id: string, copied: BorrowedSlot) {
  const v = readView({ s, copied });
  for (const b of currentBehaviorSet().values()) {
    const move = b.resolveBorrowedAttack?.(v.s, id, v.copied);
    if (move) return move;
  }
}
export function collectBehaviorMainActions(
  s: MatchState,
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
  return enabled(abilities, only).flatMap((b) => b.legalMainActions?.(v, seat, context) ?? []);
}
export function executeBehaviorMainAction(
  m: Mutation,
  seat: SeatId,
  action: Action,
  abilities: readonly AbilitySlotDefinition[],
  afterEffect: () => void,
) {
  const v = readView({ s: m.s, action });
  return enabled(abilities).some((b) => {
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
  s: MatchState,
  e: InPlayEntityRecord,
  abilities: readonly AbilitySlotDefinition[],
) {
  const v = readView({ s, e });
  return enabled(abilities).some((b) => b.canAttackAgain?.(v.s, v.e));
}
