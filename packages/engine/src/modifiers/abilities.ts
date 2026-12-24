import {
  other,
  seats,
  hasRuleBox,
  type SeatId,
  type AbilitySlotDefinition,
  type AttackSlotDefinition,
} from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { AttachmentRecord, MatchState as S, InPlayEntityRecord as E } from "../state/model.js";
import { pokemon, definition, top } from "../state/board.js";
import { ownerOf, values, effectiveTools, toolsSuppressed, protectsFromAbility } from "./active.js";
export function nativeSlots(s: S, e: E) {
  return pokemon(s, e).abilities.filter(
    (a) => !values(s, ownerOf(s, e), "suppress_abilities", e, a.id).length,
  );
}
type Source = { seat: SeatId; host: E; slot: AbilitySlotDefinition };
function suppresses(s: S, source: Source, e: E, a: AbilitySlotDefinition) {
  const { seat, host, slot } = source,
    d = pokemon(s, e),
    otherSide = seat !== ownerOf(s, e);
  if (host === e || slot.id === a.id) return false;
  if (protectsFromAbility(s, e, seat)) return false;
  if (slot.rule === "gas") return otherSide;
  if (slot.rule === "basic_lock") return d.basic;
  if (slot.rule === "opposing_basics") return otherSide && d.basic && !hasRuleBox(d);
  if (slot.mechanic === "suppress_active") return otherSide && s.players[other(seat)].active === e;
  return slot.mechanic === "suppress_box" && hasRuleBox(d) && !d.ruleTags?.includes("future");
}
function effectiveSources(s: S) {
  const sources: Source[] = seats.flatMap((seat) => {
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
  const result: (AbilitySlotDefinition & { attachment?: number })[] = [...abilities];
  if (!toolsSuppressed(s) && d.ruleTags?.some((t) => ["V", "VMAX", "VSTAR", "V-UNION"].includes(t)))
    e.attachments.forEach((a, attachment) => {
      const g = definition(s, a.card).grant;
      if (a.role === "pokemon_tool" && g) result.push({ ...g, attachment });
    });
  return result;
}
// The borrowed slot is keyed by the publicly visible print and native slot.
export function perfectionAttacks(s: S, e: E) {
  if (!queryEffectiveAbilities(s, e).some((a) => a.rule === "perfection")) return [];
  const p = s.players[ownerOf(s, e)];
  const sources = [...p.bench.map(top), ...p.discard];
  const unique = new Map<
    string,
    AttackSlotDefinition & { grant: null; borrowed: { source: CardInstanceId; slot: string } }
  >();
  for (const source of sources) {
    const def = definition(s, source);
    if (def.category !== "pokemon" || !def.ruleTags?.some((t) => t === "GX" || t === "EX"))
      continue;
    for (const body of def.attacks) {
      if (
        body.copyOpponentAttack ||
        body.copyOwnBenchAttack ||
        body.externalCheck ||
        body.powerKind === "vstar"
      )
        continue;
      const id = "perfection:" + s.instances[source]!.printId + ":" + body.id;
      if (!unique.has(id))
        unique.set(id, { ...body, id, grant: null, borrowed: { source, slot: body.id } });
    }
  }
  return [...unique.values()];
}
export const attacks = (
  s: S,
  e: E,
): (AttackSlotDefinition & {
  grant: AttachmentRecord | null;
  borrowed?: { source: CardInstanceId; slot: string };
})[] => [
  ...pokemon(s, e).attacks.map((move) => ({ ...move, grant: null })),
  ...effectiveTools(s, e).flatMap((a) =>
    (definition(s, a.card).grantedAttacks ?? []).map((move) => ({ ...move, grant: a })),
  ),
  ...perfectionAttacks(s, e),
];
