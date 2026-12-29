import type { ExtraAttack } from "../behaviors/types.js";
import { readView } from "../behaviors/view.js";
import { getCardScript, collectExtraAttacks } from "../behaviors/registry.js";
import * as content from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { AttachmentRecord, Position as S, InPlayEntityRecord as E } from "../state/model.js";
import { borrowedAttackRef } from "../domain/card-action.js";
import { board, pokemon, definition, top } from "../state/board.js";
import { ownerOf, values, effectiveTools, toolsSuppressed, protectsFromAbility } from "./active.js";
function stadiumSuppresses(s: S, target: E, slot: content.AbilitySlotDefinition) {
  if (!s.stadium) return false;
  const { card, owner: seat } = s.stadium;
  const ref = definition(s, card).script;
  const hook = ref && getCardScript(ref, s.behaviors).onQuerySuppression;
  const source = { s, seat, card, zone: "stadium" as const, params: content.scriptParams(ref) };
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
function fromBench(s: S, a: content.AbilitySlotDefinition) {
  return !!a.script && s.behaviors?.get(content.scriptId(a.script))?.benchSuppression === true;
}
export function hasBenchSuppression(s: S) {
  if (![...(s.behaviors?.values() ?? [])].some((b) => b.benchSuppression)) return false;
  return Object.values(s.instances).some(({ id }) => {
    const d = definition(s, id);
    const form = d.asPokemon ?? (d.category === "pokemon" ? d : undefined);
    return form?.abilities.some((slot) => fromBench(s, slot));
  });
}
function suppresses(s: S, source: Source, e: E, a: content.AbilitySlotDefinition) {
  const { seat, host, slot } = source;
  if (!slot.script || (host === e && slot === a)) return false;
  // Legacy queries on JSON snapshots need no registry to rule out self/same-slot suppression.
  if ((host === e || slot.id === a.id) && !fromBench(s, slot)) return false;
  const hook = getCardScript(slot.script, s.behaviors).onQuerySuppression;
  if (!hook || protectsFromAbility(s, e, seat)) return false;
  const params = content.scriptParams(slot.script);
  const origin = { s, seat, host, card: top(host), zone: "board" as const, ability: slot, params };
  return hook(readView({ ...origin, target: e, targetSeat: ownerOf(s, e), slot: a }));
}
function precedes(s: S, y: Source, x: Source) {
  if (y.host === s.players[y.seat].active && x.host === s.players[x.seat].active)
    return s.progress.activeSince[y.seat] < s.progress.activeSince[x.seat];
  const diff = (y.host.transitionSeq ?? 0) - (x.host.transitionSeq ?? 0);
  return diff === 0 ? y.seat < x.seat : diff < 0;
}
function effectiveSources(s: S) {
  const sources: Source[] = [];
  for (const seat of content.seats) {
    const { active, bench } = s.players[seat];
    if (active)
      for (const slot of nativeSlots(s, active)) sources.push({ seat, host: active, slot });
    if (s.progress.formSeq !== undefined)
      for (const host of bench)
        for (const slot of nativeSlots(s, host))
          if (fromBench(s, slot)) sources.push({ seat, host, slot });
  }
  return sources.filter(
    (x) =>
      !sources.some(
        (y) =>
          suppresses(s, y, x.host, x.slot) &&
          (!suppresses(s, x, y.host, y.slot) || precedes(s, y, x)),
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
export function topCopy(s: S, move: content.AttackSlotDefinition) {
  return s.behaviors?.get(content.scriptId(move.script) ?? "")?.copyDiscardedTop;
}
function borrowed(s: S, user: E) {
  const seat = ownerOf(s, user),
    p = s.players[seat],
    result = new Map<string, ExtraAttack>();
  if (!s.behaviors?.hooks.includes("borrowAttacks")) return [];
  const sources = [
    ...p.bench.filter((e) => e !== user).map(top),
    ...user.layers.slice(0, -1).map((l) => l.card),
  ];
  for (const host of board(p))
    for (const ability of queryEffectiveAbilities(s, host)) {
      const script = s.behaviors.get(content.scriptId(ability.script) ?? "");
      if (!script?.borrowAttacks) continue;
      for (const source of sources) {
        const candidate = definition(s, source),
          from = user.layers.some((l) => l.card === source)
            ? ("previous" as const)
            : ("bench" as const);
        const ctx = {
          s,
          seat,
          card: host.attachments[ability.attachment ?? -1]?.card ?? top(host),
          zone: "board" as const,
          host,
          ability,
          user,
          candidate,
          from,
          params: content.scriptParams(ability.script),
        };
        if (candidate.category !== "pokemon" || !script.borrowAttacks(readView(ctx))) continue;
        for (const a of candidate.attacks) {
          if (a.copy || topCopy(s, a)) continue;
          const id = borrowedAttackRef(script.id, s.instances[source]!.printId, a.id);
          if (!result.has(id))
            result.set(id, { ...a, id, grant: null, borrowed: { source, slot: a.id } });
        }
      }
    }
  return [...result.values()];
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
  ...collectExtraAttacks(s, e, queryEffectiveAbilities(s, e)).filter(
    (a) => !a.copy && !topCopy(s, a),
  ),
  ...borrowed(s, e),
];
