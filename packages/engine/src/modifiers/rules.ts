import { topCopy } from "./abilities.js";
import { Unresolved } from "../domain/unresolved.js";
export { Unresolved };
import {
  type RuleTag,
  scriptId,
  other,
  type SeatId,
  type CardDefinition,
  type AbilitySlotDefinition,
  type AttackSlotDefinition,
} from "../domain/content.js";
import type { Position as S, InPlayEntityRecord as E } from "../state/model.js";
import { matchesCardPredicate, type CardPredicate } from "../domain/predicate.js";
import { board, definition, pokemon, top } from "../state/queries.js";
import {
  queryEffectiveAbilities,
  attacks,
  queryAttackRestrictions,
  queryEffectiveEnergyUnits,
  values as modifierValues,
  queryEffectiveAttackCost,
  nativeSlots,
} from "./index.js";
import {
  applyCardRewrites,
  resolveBorrowedAttack,
  canScriptAttackAgain,
} from "../behaviors/registry.js";
import { available } from "../usage/index.js";
import { collectActiveScripts } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import type { CardInstanceId } from "../domain/identity.js";
import { matchEnergy } from "../energy/matcher.js";
import type { Task } from "../resolution/progress.js";
export const has = (s: S, e: E | null, rule: string) =>
  !!e && queryEffectiveAbilities(s, e).some((a) => scriptId(a.script) === rule);
export const field = (s: S, a: SeatId, rule: string) =>
  board(s.players[a]).some((e) => has(s, e, rule));
export function rewritten(s: S, seat: SeatId, d: CardDefinition) {
  const rival = s.players[other(seat)].active;
  return rival ? applyCardRewrites(s, seat, d, queryEffectiveAbilities(s, rival)) : d;
}
// Only native slots from a public source are eligible. Copying cannot recurse.
export function copyableAttacks(s: S, move: AttackSlotDefinition) {
  const p = s.players[s.current];
  const rival = s.players[other(s.current)].active;
  const copy = move.copy;
  const predicate = topCopy(s, move),
    card = s.progress.strike?.discardedTop;
  if (predicate && card && p.discard.includes(card)) {
    const d = definition(s, card);
    if (d.category !== "pokemon" || !predicate(readView(d))) return [];
    return d.attacks
      .filter(
        (a) =>
          !a.copy &&
          !topCopy(s, a) &&
          !a.powerKind &&
          !s.behaviors?.get(scriptId(a.script) ?? "")?.declarationCheck &&
          canDeclareAttack(s, p.active!, a, card),
      )
      .map((body) => ({ source: card, body, index: -1, name: d.name }));
  }
  const sources =
    copy?.from === "bench"
      ? p.bench.flatMap((e, index) =>
          (!copy.trait || pokemon(s, e).ruleTags?.includes(copy.trait)) &&
          matchesTarget(s, e, copy.predicate)
            ? [{ e, index }]
            : [],
        )
      : copy?.from === "opponent" && rival
        ? [{ e: rival, index: -1 }]
        : [];
  return sources.flatMap(({ e, index }) =>
    pokemon(s, e)
      .attacks.filter(
        (a) =>
          !a.copy &&
          !topCopy(s, a) &&
          (a.powerKind !== "gx" || (available(p, "gx") && !move.powerKind)) &&
          canDeclareAttack(s, p.active!, a, top(e)),
      )
      .map((body) => ({ source: top(e), body, index, name: pokemon(s, e).name })),
  );
}
export function executingAttack(s: S, id: string) {
  const declared = attacks(s, s.players[s.current].active!).find((a) => a.id === id);
  const copied = s.progress.strike?.copied;
  if (!copied) return declared ? { declared, body: declared } : undefined;
  const resolved = resolveBorrowedAttack(s, id, copied);
  if (resolved) return resolved;
  const source = definition(s, copied.source);
  const form = source.asPokemon ?? (source.category === "pokemon" ? source : undefined);
  const body = form?.attacks.find((a) => a.id === copied.slot && !a.copy);
  if (!body || topCopy(s, body)) return;
  if (declared && (declared.copy || topCopy(s, declared))) return { declared, body };
}
function canDeclareAttack(s: S, user: E, move: AttackSlotDefinition, attackCard?: CardInstanceId) {
  if (modifierValues(s, s.current, "cannot_attack", user, move.id).length) return false;
  return !collectActiveScripts(s, "onQueryCanAttack", move, attackCard).some(
    ({ source, script }) =>
      ["board", "attachment", "stadium", "attack"].includes(source.zone) &&
      script.onQueryCanAttack!(readView({ ...source, user, move })) === false,
  );
}
function requirementsMet(s: S, a: AttackSlotDefinition) {
  const { requirements } = a;
  return (
    (s.turn > 1 || s.config.rules.firstTurn?.attack || requirements?.firstTurn) &&
    s.players[s.current].lostZone.length >= (requirements?.minLostZone ?? 0) &&
    (!requirements?.bench || s.players[other(s.current)].bench.length > 0)
  );
}
export function moves(s: S, second = false) {
  const p = s.players[s.current],
    e = p.active,
    x = e?.conditions.exclusive,
    first = s.progress.strike;
  if (
    !e ||
    queryAttackRestrictions(s, e).cannotAttack ||
    x?.kind === "sleep" ||
    x?.kind === "paralysis"
  )
    return [];
  const abilities = queryEffectiveAbilities(s, e);
  const again = canScriptAttackAgain(s, e, abilities);
  const repeat = abilities.some(
    (a) => a.script && s.behaviors?.get(scriptId(a.script))?.repeatGrantedAttack,
  );
  if (second && (!first || first.count !== 1 || first.user !== e.id || (!again && !repeat)))
    return [];
  const units = queryEffectiveEnergyUnits(s, e);
  return attacks(s, e)
    .filter(
      (a) =>
        requirementsMet(s, a) &&
        canDeclareAttack(
          s,
          e,
          a.borrowed ? { ...a, id: a.borrowed.slot } : a,
          a.borrowed?.source ?? a.grant?.card,
        ) &&
        (!a.borrowed || !modifierValues(s, s.current, "cannot_attack", e, a.id).length) &&
        (!a.copy || copyableAttacks(s, a).length) &&
        (!second || repeat || (!a.grant && !first?.granted)) &&
        available(p, a.powerKind) &&
        matchEnergy(queryEffectiveAttackCost(s, e, a), units),
    )
    .map((a) => a.id);
}
export const boardAbilities = (s: S, seat: SeatId) =>
  board(s.players[seat]).flatMap((e) => queryEffectiveAbilities(s, e));
function currentLock(s: S, key: keyof S["progress"]["locks"]) {
  const lock = s.progress.locks[key];
  return lock?.seat === s.current && lock.turn === s.players[s.current].personalTurns
    ? lock
    : undefined;
}
export const handPlayLocked = (s: S, trainerOnly = false) =>
  !!currentLock(s, trainerOnly ? "trainer_hand" : "hand");
function matchingBenchSlots(s: S, traits: RuleTag[] | undefined, predicate?: CardPredicate) {
  return s.players[other(s.current)].bench.flatMap((e, i) =>
    (!traits || pokemon(s, e).ruleTags?.some((t) => traits.includes(t))) &&
    matchesTarget(s, e, predicate)
      ? [i + 1]
      : [],
  );
}
function matchesTarget(s: S, e: E, predicate?: CardPredicate) {
  return !predicate || matchesCardPredicate(pokemon(s, e), predicate, e);
}
export function benchRecipients(s: S, move: AttackSlotDefinition) {
  return matchingBenchSlots(
    s,
    move.targets && "traits" in move.targets ? move.targets.traits : undefined,
    move.targets?.predicate,
  );
}
/** Conditional costs always extend the declared attack's effective cost, not the copied text. */
export function hasExtraEnergy(
  s: S,
  declared: AttackSlotDefinition,
  cost: AttackSlotDefinition["cost"],
) {
  const e = s.players[s.current].active!;
  return !!matchEnergy(
    [...queryEffectiveAttackCost(s, e, declared, cost), ...cost],
    queryEffectiveEnergyUnits(s, e),
  );
}
function targetCount(
  spec: NonNullable<AttackSlotDefinition["targets"]>,
  available: number,
  bonus?: number,
) {
  if ("all" in spec && spec.all) return 0;
  return Math.min(bonus ?? ("count" in spec ? spec.count : undefined) ?? 1, available);
}
/** Single A4 target policy shared by execution, legal prompts and snapshot validation. */
export function damageTargets(
  s: S,
  attack: ReturnType<typeof executingAttack>,
): { slots: number[]; count: number; damage?: number | undefined } {
  if (!attack) return { slots: [], count: 0 };
  const { declared, body } = attack;
  const spec = body.targets;
  if (!spec) return { slots: [], count: 0 };
  const extra = "extraEnergy" in spec ? spec.extraEnergy : undefined;
  const bonus = extra && hasExtraEnergy(s, declared, extra.cost) ? extra : undefined;
  const damage = bonus?.damage ?? ("benchDamage" in spec ? spec.benchDamage : undefined);
  if (!damage && !("zone" in spec)) return { slots: [], count: 0 };
  const traits = bonus?.traits ?? ("traits" in spec ? spec.traits : undefined);
  const slots = matchingBenchSlots(s, traits, spec.predicate);
  const active = s.players[other(s.current)].active;
  if (
    "zone" in spec &&
    spec.zone === "any_opponent" &&
    active &&
    matchesTarget(s, active, spec.predicate)
  )
    slots.unshift(0);
  return {
    slots,
    count: targetCount(spec, slots.length, bonus?.targetCount),
    damage,
  };
}
export const actor = (s: S, t: Task) =>
  t.kind === "damage_response_order"
    ? other(s.current)
    : t.kind === "switch"
      ? t.seat
      : t.kind === "h" || t.kind === "dream"
        ? s.staging[0]!.owner
        : (s.stack.at(-1)?.controller ?? s.current);
export function prizeOpportunity(s: S, id: S["staging"][number]["card"]) {
  const effect = definition(s, id).prizeEffect;
  return effect === "dream" ||
    (s.instances[id]!.owner === s.current && s.checkpointOrigin !== "checkup")
    ? effect
    : undefined;
}
export function dreamCandidates(s: S, seat: SeatId) {
  return s.players[seat].deck.filter((id) => {
    const d = definition(s, id);
    return d.category === "pokemon" && !d.vunionPart && d.stage !== "vunion" && d.setup !== "ban";
  });
}
export const trainerLocked = (s: S) => !!currentLock(s, "trainer");
export function protectedTarget(s: S, e: E) {
  const lock = currentLock(s, "protection");
  return !!lock && lock.target === e.id;
}
export function ensureResolved(s: S) {
  if (!s.turn) return;
  const sources = conflict(s);
  if (sources) throw new Unresolved("abilities", sources);
}
export const energyIndices = (s: S) =>
  s.players[s.stack.at(-1)?.controller ?? s.current].active!.attachments.flatMap((a, i) =>
    a.role === "basic_energy" || a.role === "special_energy" ? [i] : [],
  );
export function options(s: S, t: Task) {
  const print = (id: string) => s.instances[id]!.printId;
  switch (t.kind) {
    case "designation":
      return ["heads", "tails", "decline"];
    case "discard_energy":
      return energyIndices(s);
    case "copy_attack":
    case "copy_bench_attack": {
      const move = executingAttack(s, t.move)?.declared;
      if (!move) return [];
      return copyableAttacks(s, move).map((a) =>
        t.kind === "copy_attack" ? a.body.id : a.index + ":" + a.body.id,
      );
    }
    case "second":
      return ["decline", ...t.moves];
    case "switch":
      return s.players[other(s.current)].bench.map((e) => print(top(e)));
    case "borrow":
      return ["decline", ...t.cards.map(print)];
    case "reroll":
      return ["keep", "reroll"];
    case "h":
      return [
        "hand",
        ...(s.progress.bonusDepth ? s.staging.slice(0, 1) : s.staging).map((x) => print(x.card)),
      ];
    case "dream":
      return ["decline", ...dreamCandidates(s, actor(s, t)).map(print)];
    default:
      return [];
  }
}
// Only facing sources can form a mutual active suppression cycle.
export function conflict(s: S, staticCheck = false) {
  const slots = (seat: SeatId) => {
    const active = s.players[seat].active;
    if (!staticCheck) return active ? nativeSlots(s, active) : [];
    const defs = Object.values(s.instances)
      .filter((i) => i.owner === seat)
      .map((i) => definition(s, i.id));
    return defs.flatMap((d) => (d.category === "pokemon" ? d.abilities : []));
  };
  return suppressionConflict(slots, s.behaviors);
}
// The pre-deal admission check uses the same predicate, before any state or
// private starting cards are generated.
export function suppressionConflict(
  slots: (seat: SeatId) => AbilitySlotDefinition[],
  scripts: S["behaviors"],
) {
  for (const seat of ["A", "B"] as const) {
    for (const source of slots(seat)) {
      const conflicts = source.script && scripts?.get(scriptId(source.script))?.conflictsWith;
      if (!conflicts) continue;
      const rival = slots(other(seat)).find(
        (slot) => slot.script && conflicts.includes(scriptId(slot.script)),
      );
      if (rival) return [source.id, rival.id];
    }
  }
  return null;
}
export function diagnostic(
  s: Pick<S, "commitVersion">,
  step: string,
  sources: string[],
  missingEvidence = "mutual suppression ruling",
) {
  const conflictingOrders = sources.length ? [sources, [...sources].reverse()] : [];
  return {
    sources,
    step,
    conflictingOrders,
    missingEvidence,
    lastTrustedCommitVersion: s.commitVersion,
  };
}
