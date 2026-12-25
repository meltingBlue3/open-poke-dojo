import {
  other,
  type SeatId,
  type CardDefinition,
  type AbilitySlotDefinition,
  type AttackSlotDefinition,
} from "../domain/content.js";
import type { MatchState as S, InPlayEntityRecord as E } from "../state/model.js";
import { board, definition, pokemon, top, remainingHP } from "../state/queries.js";
import {
  queryEffectiveAbilities,
  attacks,
  nativeSlots,
  queryAttackRestrictions,
  queryEffectiveEnergyUnits,
  queryEffectiveAttackCost,
  values,
} from "./index.js";
import {
  applyBehaviorCardRewrites,
  collectBehaviorMainActions,
  resolveBehaviorBorrowedAttack,
  canBehaviorAttackAgain,
} from "../behaviors/registry.js";
import { available } from "../usage/index.js";
import { matchEnergy } from "../energy/matcher.js";
import type { Task } from "../resolution/progress.js";
export const has = (s: S, e: E | null, rule: string) =>
  !!e && queryEffectiveAbilities(s, e).some((a) => a.rule === rule);
export const field = (s: S, a: SeatId, rule: string) =>
  board(s.players[a]).some((e) => has(s, e, rule));
export function rewritten(s: S, seat: SeatId, d: CardDefinition) {
  const rival = s.players[other(seat)].active;
  return rival ? applyBehaviorCardRewrites(s, seat, d, queryEffectiveAbilities(s, rival)) : d;
}
// Only a current form's own slots can be borrowed. Nested borrowing is not supported.
export function copyableAttacks(s: S, move: AttackSlotDefinition) {
  const p = s.players[s.current];
  const rival = s.players[other(s.current)].active;
  const sources = move.copyOwnBenchAttack
    ? p.bench.flatMap((e, index) =>
        pokemon(s, e).ruleTags?.includes(move.copyOwnBenchAttack!) ? [{ e, index }] : [],
      )
    : move.copyOpponentAttack && rival
      ? [{ e: rival, index: -1 }]
      : [];
  return sources.flatMap(({ e, index }) =>
    pokemon(s, e)
      .attacks.filter(
        (a) =>
          !a.copyOpponentAttack &&
          !a.copyOwnBenchAttack &&
          (a.powerKind !== "gx" || (available(p, "gx") && !move.powerKind)),
      )
      .map((body) => ({ source: top(e), body, index, name: pokemon(s, e).name })),
  );
}
export function executingAttack(s: S, id: string) {
  const declared = attacks(s, s.players[s.current].active!).find((a) => a.id === id);
  const copied = s.progress.strike?.copied;
  if (!copied) return declared ? { declared, body: declared } : undefined;
  const resolved = resolveBehaviorBorrowedAttack(s, id, copied);
  if (resolved) return resolved;
  if (!declared || (!declared.copyOpponentAttack && !declared.copyOwnBenchAttack)) return;
  const source = definition(s, copied.source);
  const form = source.asPokemon ?? (source.category === "pokemon" ? source : undefined);
  const body = form?.attacks.find(
    (a) => a.id === copied.slot && !a.copyOpponentAttack && !a.copyOwnBenchAttack,
  );
  if (body) return { declared, body };
}
export function moves(s: S, second = false) {
  const p = s.players[s.current],
    e = p.active!,
    x = e.conditions.exclusive,
    first = s.progress.strike;
  if (
    !e ||
    queryAttackRestrictions(s, e).cannotAttack ||
    x?.kind === "sleep" ||
    x?.kind === "paralysis"
  )
    return [];
  const again = canBehaviorAttackAgain(s, e, queryEffectiveAbilities(s, e));
  if (
    second &&
    (!first || first.count !== 1 || first.user !== e.id || (!again && !has(s, e, "repeat")))
  )
    return [];
  const units = queryEffectiveEnergyUnits(s, e);
  return attacks(s, e)
    .filter(
      (a) =>
        (s.turn > 1 || s.config.rules.firstTurn?.attack || a.firstTurn) &&
        p.lostZone.length >= (a.minLostZone ?? 0) &&
        !values(s, s.current, "cannot_attack", e, a.id).length &&
        (!(a.copyOpponentAttack || a.copyOwnBenchAttack) || copyableAttacks(s, a).length) &&
        (!second || has(s, e, "repeat") || (!a.grant && !first?.granted)) &&
        (!a.requiresBench || s.players[other(s.current)].bench.length) &&
        available(p, a.powerKind) &&
        matchEnergy(queryEffectiveAttackCost(s, e, a), units),
    )
    .map((a) => a.id);
}
export function embrace(s: S, seat: SeatId) {
  return collectBehaviorMainActions(
    s,
    seat,
    { handPlayLocked: handPlayLocked(s), remainingHP: (e) => remainingHP(s, e) },
    boardAbilities(s, seat),
    "embrace",
  ).filter((a) => a.kind === "embrace");
}
export const boardAbilities = (s: S, seat: SeatId) =>
  board(s.players[seat]).flatMap((e) => queryEffectiveAbilities(s, e));
export function handPlayLocked(s: S, trainerOnly = false) {
  const lock = s.progress.locks[trainerOnly ? "trainer_hand" : "hand"];
  return lock?.seat === s.current && lock.turn === s.players[s.current].personalTurns;
}
function matchingBenchSlots(s: S, traits: AttackSlotDefinition["benchDamageTraits"]) {
  return s.players[other(s.current)].bench.flatMap((e, i) =>
    !traits || pokemon(s, e).ruleTags?.some((t) => traits.includes(t)) ? [i + 1] : [],
  );
}
export function benchRecipients(s: S, move: AttackSlotDefinition) {
  return matchingBenchSlots(s, move.benchDamageTraits);
}
/** Conditional costs always extend the declared attack's effective cost, not the copied text. */
export function hasExtraEnergy(
  s: S,
  declared: AttackSlotDefinition,
  cost: AttackSlotDefinition["cost"],
) {
  const e = s.players[s.current].active!;
  return !!matchEnergy(
    [...queryEffectiveAttackCost(s, e, declared), ...cost],
    queryEffectiveEnergyUnits(s, e),
  );
}
/** Single A4 target policy shared by execution, legal prompts and snapshot validation. */
export function damageTargets(
  s: S,
  attack: ReturnType<typeof executingAttack>,
): { slots: number[]; count: number; damage?: number | undefined } {
  if (!attack) return { slots: [], count: 0 };
  const { declared, body } = attack;
  const extra = body.extraEnergyBenchDamage;
  const bonus = extra && hasExtraEnergy(s, declared, extra.cost) ? extra : undefined;
  const damage = bonus?.damage ?? body.benchDamage;
  if (!damage && !body.damageTarget) return { slots: [], count: 0 };
  const traits = bonus?.traits ?? body.benchDamageTraits;
  const slots = matchingBenchSlots(s, traits);
  if (body.damageTarget === "any_opponent") slots.unshift(0);
  return {
    slots,
    count: body.benchDamageAll
      ? 0
      : Math.min(bonus?.targetCount ?? body.targetCount ?? 1, slots.length),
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
export function trainerLocked(s: S) {
  const lock = s.progress.locks.trainer;
  return lock?.seat === s.current && lock.turn === s.players[s.current].personalTurns;
}
export function protectedTarget(s: S, e: E) {
  const lock = s.progress.locks.protection;
  return (
    lock?.seat === s.current &&
    lock.turn === s.players[s.current].personalTurns &&
    lock.target === e.id
  );
}
export class Unresolved extends Error {
  constructor(
    readonly step: string,
    readonly sources: string[] = [],
  ) {
    super(step);
  }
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
  return suppressionConflict(slots);
}
// The pre-deal admission check uses the same predicate, before any state or
// private starting cards are generated.
export function suppressionConflict(slots: (seat: SeatId) => AbilitySlotDefinition[]) {
  for (const seat of ["A", "B"] as const) {
    const flutter = slots(seat).find((a) => a.mechanic === "suppress_active");
    const rival = slots(other(seat)).find((a) => a.rule === "gas" || a.rule === "basic_lock");
    if (flutter && rival) return [flutter.id, rival.id];
  }
  return null;
}
export function diagnostic(s: S, staticCheck = false, proposal = s) {
  const sources = conflict(proposal, staticCheck) ?? [];
  return {
    sources,
    step: staticCheck ? "admission" : "abilities",
    conflictingOrders: sources.length ? [sources, [...sources].reverse()] : [],
    missingEvidence: "mutual suppression ruling",
    lastTrustedCommitVersion: s.commitVersion,
  };
}
