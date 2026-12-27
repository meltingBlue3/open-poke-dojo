import { readView } from "../behaviors/view.js";
import { getCardScript, collectExtraAttacks } from "../behaviors/registry.js";
import * as content from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { AttachmentRecord, Position as S, InPlayEntityRecord as E } from "../state/model.js";
import { pokemon, definition, top } from "../state/board.js";
import { ownerOf, values, effectiveTools, toolsSuppressed, protectsFromAbility } from "./active.js";
function stadiumSuppresses(s: S, target: E, slot: content.AbilitySlotDefinition) {
  if (!s.stadium) return false;
  const { card, owner: seat } = s.stadium;
  const id = definition(s, card).script;
  const hook = id && getCardScript(id, s.behaviors).onQuerySuppression;
  const source = { s, seat, card, zone: "stadium" as const };
  return hook && hook(readView({ ...source, target, targetSeat: ownerOf(s, target), slot }));
}
export function nativeSlots(s: S, e: E) {
  return pokemon(s, e).abilities.filter(
    (a) =>
      !stadiumSuppresses(s, e, a) &&
      !values(s, ownerOf(s, e), "suppress_abilities", e, a.id).length,
  );
}
type Source = { seat: content.SeatId; host: E; slot: content.AbilitySlotDefinition };
function suppresses(s: S, source: Source, e: E, a: content.AbilitySlotDefinition) {
  const { seat, host, slot } = source;
  if (!slot.script || host === e || slot.id === a.id) return false;
  const hook = getCardScript(slot.script, s.behaviors).onQuerySuppression;
  if (!hook || protectsFromAbility(s, e, seat)) return false;
  const origin = { s, seat, host, card: top(host), zone: "board" as const, ability: slot };
  return hook(readView({ ...origin, target: e, targetSeat: ownerOf(s, e), slot: a }));
}
function effectiveSources(s: S) {
  const sources: Source[] = content.seats.flatMap((seat) => {
    const host = s.players[seat].active;
    return host ? nativeSlots(s, host).map((slot) => ({ seat, host, slot })) : [];
  });
  return sources.filter(
    (x) =>
      !sources.some(
        (y) =>
          suppresses(s, y, x.host, x.slot) &&
          (!suppresses(s, x, y.host, y.slot) ||
            s.progress.activeSince[y.seat] < s.progress.activeSince[x.seat]),
      ),
  );
}
export function queryEffectiveAbilities(s: S, e: E) {
  const d = pokemon(s, e),
    sources = effectiveSources(s);
  const abilities = nativeSlots(s, e).filter((a) => !sources.some((x) => suppresses(s, x, e, a)));
  const result: (content.AbilitySlotDefinition & { attachment?: number })[] = [...abilities];
  if (!toolsSuppressed(s) && d.ruleTags?.some((t) => ["V", "VMAX", "VSTAR", "V-UNION"].includes(t)))
    e.attachments.forEach((a, attachment) => {
      const g = definition(s, a.card).grant;
      if (a.role === "pokemon_tool" && g && !stadiumSuppresses(s, e, g))
        result.push({ ...g, attachment });
    });
  return result;
}
export const attacks = (
  s: S,
  e: E,
): (content.AttackSlotDefinition & {
  grant: AttachmentRecord | null;
  borrowed?: { source: CardInstanceId; slot: string };
})[] => [
  ...pokemon(s, e).attacks.map((move) => ({ ...move, grant: null })),
  ...effectiveTools(s, e).flatMap((a) =>
    (definition(s, a.card).grantedAttacks ?? []).map((move) => ({ ...move, grant: a })),
  ),
  ...collectExtraAttacks(s, e, queryEffectiveAbilities(s, e)),
];
