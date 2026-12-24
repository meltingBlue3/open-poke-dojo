import type { AbilitySlotDefinition, CardDefinition, SeatId } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import type { MatchState, Action, InPlayEntityRecord } from "../state/model.js";
import { rewrite } from "./builtin/rewrite.js";
import { perfection } from "./builtin/perfection.js";
import { embraceBehavior } from "./builtin/embrace.js";
import { festival } from "./builtin/festival.js";
import { harmony } from "./builtin/harmony.js";
import type { CardBehavior, BorrowedSlot } from "./types.js";
import { board } from "../state/board.js";
import { readView, withBehaviorMutation } from "./view.js";

const registry = new Map<string, CardBehavior>();
export function registerCardBehavior(behavior: CardBehavior): () => void {
  const id = behavior.id;
  if (!id || registry.has(id)) throw Error("invalid or duplicate card behavior: " + id);
  registry.set(id, behavior);
  let registered = true;
  return () => {
    if (registered) registry.delete(id);
    registered = false;
  };
}
for (const plugin of [rewrite, perfection, embraceBehavior, festival, harmony])
  registerCardBehavior(plugin);
export function getCardBehavior(id: string): CardBehavior {
  const entry = registry.get(id);
  if (!entry) throw Error("unregistered card behavior: " + id);
  return entry;
}
export function listCardBehaviors(): CardBehavior[] {
  return [...registry.values()];
}

export function activeBehaviorIds(abilities: readonly AbilitySlotDefinition[]): string[] {
  const ids = new Set<string>();
  for (const a of abilities) {
    if (a.behavior !== undefined) ids.add(getCardBehavior(a.behavior).id);
    if (a.rule && registry.has(a.rule)) ids.add(a.rule);
  }
  return [...ids];
}
function enabled(abilities: readonly AbilitySlotDefinition[], only?: string) {
  const ids = activeBehaviorIds(abilities);
  // Registration order keeps legacy embrace actions before harmony, irrespective of board order.
  return [...registry.values()].filter((b) => ids.includes(b.id) && (!only || only === b.id));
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
  for (const b of registry.values()) {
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
