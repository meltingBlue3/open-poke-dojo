import { borrowedAttackRef, borrowedAttackSource } from "../domain/card-action.js";
import { definition } from "../state/board.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { AbilitySlotDefinition, CardDefinition, SeatId } from "../domain/content.js";
import { scriptId, scriptParams, type ScriptRef } from "../domain/content.js";
import type { Position, InPlayEntityRecord } from "../state/model.js";
import type { CardHooks, PassiveZone } from "./hooks.js";
import type { CardScript, CardScriptSet, BorrowedSlot } from "./types.js";
import { readView } from "./view.js";

export function compareScripts(a: CardScript, b: CardScript) {
  return (a.priority ?? 0) - (b.priority ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Snapshot the hooks and expose only a frozen read-only facade of the private sorted map.
 * Object.freeze(Map) alone does not prevent Map#set/delete/clear. */
export function createScriptSet(plugins: readonly CardScript[] = []): CardScriptSet {
  const entries = [...plugins];
  const ids = new Set<string>();
  for (const { id, priority } of entries) {
    if (!id.trim() || ids.has(id)) throw Error("invalid or duplicate card behavior: " + id);
    if (priority !== undefined && !Number.isFinite(priority))
      throw Error("invalid card behavior priority: " + id);
    ids.add(id);
  }
  const map = new Map(
    entries.sort(compareScripts).map((behavior) => [
      behavior.id,
      Object.freeze({
        ...behavior,
        ...(behavior.passiveZones
          ? { passiveZones: Object.freeze([...behavior.passiveZones]) }
          : {}),
        ...(behavior.conflictsWith
          ? { conflictsWith: Object.freeze([...behavior.conflictsWith]) }
          : {}),
      }),
    ]),
  );
  const hookNames = (zone?: PassiveZone) =>
    Object.freeze([
      ...new Set(
        entries.flatMap((script) =>
          !zone || script.passiveZones?.includes(zone)
            ? (Object.keys(script) as (keyof CardHooks)[]).filter(
                (key) => typeof script[key] === "function",
              )
            : [],
        ),
      ),
    ]);
  const tags = entries.flatMap((script) =>
    script.forTag ? [[script.forTag, script.id] as const] : [],
  );
  if (new Set(tags.map(([key]) => key)).size !== tags.length)
    throw Error("duplicate rule tag script");
  const set: CardScriptSet = {
    tagScripts: Object.freeze(Object.fromEntries(tags)),
    hooks: hookNames(),
    passiveHooks: Object.freeze({
      hand: hookNames("hand"),
      discard: hookNames("discard"),
      prizes: hookNames("prizes"),
    }),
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

export const EMPTY_SCRIPT_SET = createScriptSet();

export function getCardScript(ref: ScriptRef, behaviors = EMPTY_SCRIPT_SET): CardScript {
  const id = scriptId(ref);
  const entry = behaviors.get(id);
  if (!entry) throw Error("unregistered card behavior: " + id);
  return entry;
}
export function listCardScripts(behaviors = EMPTY_SCRIPT_SET): CardScript[] {
  return [...behaviors.values()];
}

export function activeScriptIds(
  abilities: readonly AbilitySlotDefinition[],
  behaviors = EMPTY_SCRIPT_SET,
): string[] {
  const ids = new Set<string>();
  for (const a of abilities) {
    if (a.script) ids.add(getCardScript(a.script, behaviors).id);
  }
  return [...behaviors.keys()].filter((id) => ids.has(id));
}
function enabledScripts(s: Position, abilities: readonly AbilitySlotDefinition[], only?: string) {
  const ids = activeScriptIds(abilities, s.behaviors);
  return ids
    .filter((id) => !only || only === id)
    .flatMap((id) => {
      const script = getCardScript(id, s.behaviors);
      const refs = abilities.filter((a) => scriptId(a.script) === id);
      // Preserve the original one-call-per-ID semantics for unparameterized abilities.
      let bare = false;
      return refs.flatMap((a) => {
        const params = scriptParams(a.script);
        if (!params && bare) return [];
        if (!params) bare = true;
        return [{ script, params: readView(params) }];
      });
    });
}

export function applyCardRewrites(
  s: Position,
  seat: SeatId,
  def: CardDefinition,
  abilities: readonly AbilitySlotDefinition[],
) {
  let current = def;
  for (const {
    script: { rewriteCard },
    params,
  } of enabledScripts(s, abilities)) {
    if (!rewriteCard) continue;
    const v = readView({ s, current });
    const next = rewriteCard(v.s, seat, v.current, params);
    if (next !== v.current) current = next;
  }
  return current;
}
export function collectExtraAttacks(
  s: Position,
  e: InPlayEntityRecord,
  abilities: readonly AbilitySlotDefinition[],
  only?: string,
) {
  const v = readView({ s, e });
  return enabledScripts(s, abilities, only).flatMap(
    ({ script, params }) => script.extraAttacks?.(v.s, v.e, params) ?? [],
  );
}
/** Eligibility was checked at declaration. Resolve the frozen source even after suppression changes. */
export function resolveBorrowedAttack(s: Position, id: string, copied: BorrowedSlot) {
  const ref = borrowedAttackSource(id);
  if (ref && s.behaviors?.get(ref.scriptId)?.borrowAttacks) {
    const d = definition(s, copied.source);
    if (
      d.category !== "pokemon" ||
      borrowedAttackRef(ref.scriptId, s.instances[copied.source]!.printId, copied.slot) !== id
    )
      return;
    const body = d.attacks.find((a) => a.id === copied.slot && !a.copy);
    if (body && !s.behaviors.get(scriptId(body.script) ?? "")?.copyDiscardedTop)
      return { declared: { ...body, id }, body };
    return;
  }
  const v = readView({ s, copied });
  for (const b of (s.behaviors ?? EMPTY_SCRIPT_SET).values()) {
    const move = b.resolveBorrowedAttack?.(v.s, id, v.copied);
    if (move) return move;
  }
}
export function canScriptAttackAgain(
  s: Position,
  e: InPlayEntityRecord,
  abilities: readonly AbilitySlotDefinition[],
) {
  const v = readView({ s, e });
  return enabledScripts(s, abilities).some(({ script, params }) =>
    script.canAttackAgain?.(v.s, v.e, params),
  );
}

export function manualEffect(
  s: Position,
  seat: SeatId,
  host: InPlayEntityRecord,
  ability: AbilitySlotDefinition,
  card: CardInstanceId,
) {
  if (!ability.script) return;
  const script = getCardScript(ability.script, s.behaviors);
  const params = scriptParams(ability.script);
  return script.manualEffect?.(
    readView({ s, seat, host, ability, card, params, zone: "board" as const }),
  );
}
