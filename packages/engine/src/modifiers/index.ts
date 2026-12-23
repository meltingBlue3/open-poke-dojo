import {
  other,
  hasRuleBox,
  seats,
  type SeatId,
  type RuleTag,
  type CardDefinition,
  type AbilitySlotDefinition,
  type AttackSlotDefinition,
} from "../domain/content.js";
import type {
  CardInstanceId,
  InPlayEntityId,
  EnergyAttributeCode as Energy,
} from "../domain/identity.js";
import type { MatchState as S, InPlayEntityRecord as E, AttachmentRecord } from "../state/model.js";
import { board, pokemon, definition, top, remainingPrizes } from "../state/queries.js";
export interface ActiveModifier {
  id: string;
  sourceEntityId?: InPlayEntityId;
  sourceCardId: CardInstanceId;
  owner: SeatId;
  target?: InPlayEntityId;
  seat?: SeatId;
  scope: "entity" | "seat" | "global" | "active" | "bench";
  kind:
    | "damage_out"
    | "damage_in"
    | "max_hp"
    | "retreat_delta"
    | "bench_limit"
    | "tool_limit"
    | "suppress_abilities"
    | "suppress_special_energy"
    | "cannot_attack"
    | "cannot_retreat"
    | "cannot_play_stadium"
    | "cannot_attach_special_energy"
    | "cannot_play_item"
    | "delayed_knockout"
    | "attack_damage_prize"
    | "extra_prize"
    | "zero_prize";
  value: number;
  filter?: {
    basic?: boolean;
    ruleBox?: boolean;
    requireTrait?: RuleTag;
    excludeTrait?: RuleTag;
    excludeSlotId?: string;
    attackSlotId?: string;
    pokemonType?: Energy;
    opponentActiveOnly?: boolean;
    sourceSlotId?: string;
  };
  duration:
    | "while_in_play"
    | "while_active"
    | "until_end_of_own_turn"
    | "until_end_of_opponent_next_turn"
    | "until_end_of_next_turn_of"
    | "until_match_end"
    | "until_attack_end";
  nextTurnOf?: SeatId;
  expires?: { seat: SeatId; turn: number };
  attackApplied?: boolean;
  specialText?: boolean;
}
// Bind semantic deadlines once at creation. Extra turns advance only their seat.
export function anchorModifier(s: S, m: ActiveModifier): ActiveModifier {
  const { duration, owner } = m;
  if (
    duration === "while_in_play" ||
    duration === "while_active" ||
    duration === "until_match_end" ||
    duration === "until_attack_end"
  )
    return { ...m };
  const seat =
    duration === "until_end_of_opponent_next_turn"
      ? other(owner)
      : duration === "until_end_of_next_turn_of"
        ? (m.nextTurnOf ?? owner)
        : owner;
  const current = duration === "until_end_of_own_turn" && s.current === owner;
  return { ...m, expires: { seat, turn: s.players[seat].personalTurns + Number(!current) } };
}
export const ownerOf = (s: S, e: E) => s.instances[top(e)]!.owner;
const stadium = (s: S) => s.stadium && definition(s, s.stadium.card).stadiumRule;
export const toolsSuppressed = (s: S) => stadium(s) === "suppress_tools";
export function live(s: S, m: ActiveModifier) {
  if (m.expires && s.players[m.expires.seat].personalTurns > m.expires.turn) return false;
  if (m.duration !== "while_active" && m.duration !== "while_in_play") return true;
  const p = s.players[m.owner];
  return (
    (m.duration === "while_in_play" && s.stadium?.card === m.sourceCardId) ||
    board(p).some(
      (e) =>
        (!m.sourceEntityId || m.sourceEntityId === e.id) &&
        (m.duration !== "while_active" || p.active === e) &&
        (top(e) === m.sourceCardId || e.attachments.some((a) => a.card === m.sourceCardId)),
    )
  );
}
export function values(
  s: S,
  seat: SeatId,
  kind: ActiveModifier["kind"],
  e?: E,
  slot?: string,
  recipient?: E,
): number[] {
  return s.modifiers
    .filter((m) => {
      if (m.kind !== kind || !live(s, m) || (m.seat && m.seat !== seat)) return false;
      if (
        (m.duration === "while_in_play" || m.duration === "while_active") &&
        toolsSuppressed(s) &&
        board(s.players[m.owner]).some((host) => tools(host).some((a) => a.card === m.sourceCardId))
      )
        return false;
      if (m.specialText && e && kind !== "suppress_special_energy" && suppressed(s, e))
        return false;
      if (m.scope === "seat" && (m.seat ?? m.owner) !== seat) return false;
      if (m.scope === "entity" && (!e || (m.target ?? m.sourceEntityId) !== e.id)) return false;
      if (m.scope === "active" && e !== s.players[seat].active) return false;
      if (m.scope === "bench" && (!e || !s.players[seat].bench.includes(e))) return false;
      const f = m.filter;
      if (!f) return true;
      if (f.excludeSlotId && slot === f.excludeSlotId) return false;
      if (f.attackSlotId && f.attackSlotId !== slot) return false;
      if (f.opponentActiveOnly && recipient !== s.players[other(seat)].active) return false;
      if (
        f.sourceSlotId &&
        !board(s.players[m.owner]).some(
          (x) =>
            x.id === m.sourceEntityId &&
            pokemon(s, x).abilities.some((a) => a.id === f.sourceSlotId),
        )
      )
        return false;
      if (!e) return true;
      const d = pokemon(s, e);
      return (
        (f.basic === undefined || d.basic === f.basic) &&
        (f.ruleBox === undefined || hasRuleBox(d) === f.ruleBox) &&
        (!f.requireTrait || !!d.ruleTags?.includes(f.requireTrait)) &&
        (!f.excludeTrait || !d.ruleTags?.includes(f.excludeTrait)) &&
        (!f.pokemonType || d.attribute === f.pokemonType)
      );
    })
    .map((m) => m.value);
}
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const delta = (s: S, e: E, k: ActiveModifier["kind"]) => sum(values(s, ownerOf(s, e), k, e));
export const tools = (e: E) => e.attachments.filter((a) => a.role === "pokemon_tool");
// A silenced Tool still occupies its slot and is still discarded with its host.
export const effectiveTools = (s: S, e: E) => (toolsSuppressed(s) ? [] : tools(e));
export const queryEffectiveMaxHP = (s: S, e: E) => pokemon(s, e).hp + delta(s, e, "max_hp");
export function queryEffectiveRetreat(s: S, e: E) {
  const d = pokemon(s, e);
  if (
    d.basic &&
    board(s.players[ownerOf(s, e)]).some((host) =>
      queryEffectiveAbilities(s, host).some((a) => a.rule === "free_basic_retreat"),
    )
  )
    return 0;
  const reduction = effectiveTools(s, e).reduce(
    (total, a) => total + (definition(s, a.card).retreatReduction ?? 0),
    0,
  );
  return Math.max(0, d.retreat + delta(s, e, "retreat_delta") - reduction);
}
export function queryEffectiveAttackCost(s: S, e: E, move: AttackSlotDefinition) {
  const abilities = queryEffectiveAbilities(s, e);
  if (
    abilities.some(
      (a) =>
        a.waiveAttackCost &&
        s.players[ownerOf(s, e)].lostZone.length >= a.waiveAttackCost.minLostZone,
    )
  )
    return [];
  const opponent = other(ownerOf(s, e));
  const alternate = move.altCostIfOpponentTrait;
  const cost =
    alternate &&
    board(s.players[opponent]).some((host) => pokemon(s, host).ruleTags?.includes(alternate.trait))
      ? alternate.cost
      : move.cost;
  let reduction = abilities.some((a) => a.reduceColorlessByOpponentPrizes === move.id)
    ? Math.max(0, s.config.rules.prizeCount - remainingPrizes(s.players[opponent]))
    : 0;
  if (abilities.some((a) => a.reduceColorlessByOpponentV))
    reduction += board(s.players[opponent]).filter((host) =>
      pokemon(s, host).ruleTags?.some((tag) => ["V", "VMAX", "VSTAR", "V-UNION"].includes(tag)),
    ).length;
  return cost.filter((unit) => {
    if (unit !== 11 || !reduction) return true;
    reduction--;
    return false;
  });
}
export const queryAttackRestrictions = (s: S, e: E) => ({
  cannotAttack: !!delta(s, e, "cannot_attack"),
  cannotRetreat: !!delta(s, e, "cannot_retreat"),
});
export const suppressed = (s: S, e: E) =>
  stadium(s) === "suppress_energy" || !!delta(s, e, "suppress_special_energy");
export function canAttachEnergy(
  s: S,
  e: E,
  d: CardDefinition,
  originZone: "hand" | "deck" | "discard" | "attachment" = "deck",
) {
  if (d.category !== "energy") return false;
  if (
    originZone === "hand" &&
    !d.basic &&
    values(s, ownerOf(s, e), "cannot_attach_special_energy", e).length
  )
    return false;
  // Suppression begins only after a special Energy is in play. It cannot
  // waive a hand attachment cost or let a non-matching host receive a new
  // restricted Energy. Movement of an already attached card is different.
  if (d.basic || originZone === "attachment") return true;
  const profile = d.energyProfile;
  if (profile?.hostTrait && !pokemon(s, e).ruleTags?.includes(profile.hostTrait)) return false;
  return !(
    originZone === "hand" &&
    profile?.text === "aurora" &&
    s.players[ownerOf(s, e)].hand.length <= 1
  );
}
export function protectsFromAbility(s: S, e: E, source: SeatId) {
  return (
    source !== ownerOf(s, e) &&
    !suppressed(s, e) &&
    e.attachments.some(
      (a) => a.role === "special_energy" && definition(s, a.card).energyProfile?.protectAbilities,
    )
  );
}
export function attachmentUnits(s: S, e: E, a: AttachmentRecord): Energy[][] {
  if (a.role !== "basic_energy" && a.role !== "special_energy") return [];
  if (a.role === "special_energy" && suppressed(s, e)) return [[11]];
  const d = definition(s, a.card),
    p = d.energyProfile,
    seat = ownerOf(s, e);
  const override = p?.override;
  if (
    override &&
    (override.when === "stage2"
      ? pokemon(s, e).stage === "stage2"
      : e.attachments.some((x) => x.id !== a.id && x.role === "special_energy"))
  )
    return override.units.map((u) => [...u]);
  if (
    p?.text === "reversal" &&
    !hasRuleBox(pokemon(s, e)) &&
    !pokemon(s, e).basic &&
    pokemon(s, e).stage !== "basic" &&
    remainingPrizes(s.players[seat]) > remainingPrizes(s.players[other(seat)])
  )
    return Array.from({ length: 3 }, () => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  return p
    ? p.units.map((u) => [...u])
    : d.category === "energy"
      ? (d.provides?.map((x) => [x]) ?? [])
      : [];
}
export const queryEffectiveEnergyUnits = (s: S, e: E) =>
  e.attachments.flatMap((a) => attachmentUnits(s, e, a));
export function queryEffectiveWeakness(s: S, target: E) {
  const d = pokemon(s, target);
  if (
    seats.some((seat) =>
      board(s.players[seat]).some((source) =>
        queryEffectiveAbilities(s, source).some(
          (a) =>
            a.removeWeaknessForAttribute === d.attribute && !protectsFromAbility(s, target, seat),
        ),
      ),
    )
  )
    return null;
  if (protectsFromAbility(s, target, other(ownerOf(s, target)))) return d.weakness;
  for (const source of board(s.players[other(ownerOf(s, target))])) {
    for (const { weaknessOverride } of queryEffectiveAbilities(s, source)) {
      if (weaknessOverride?.targetAttribute === d.attribute)
        return { attribute: weaknessOverride.attribute, factor: weaknessOverride.factor };
    }
  }
  return d.weakness;
}

export function attackBaseDamage(
  s: S,
  user: E,
  move: AttackSlotDefinition,
  declared: AttackSlotDefinition,
) {
  const bonus = move.damageBonus;
  if (!bonus) return move.damage;
  const seat = ownerOf(s, user);
  const opponent = s.players[other(seat)];
  switch (bonus.kind) {
    case "own_attached_named":
      // Counts physical, named Energy cards in their current attached Energy role.
      return (
        move.damage +
        bonus.per *
          board(s.players[seat])
            .flatMap((e) => e.attachments)
            .filter(
              (a) =>
                (a.role === "basic_energy" || a.role === "special_energy") &&
                definition(s, a.card).name === bonus.name,
            ).length
      );
    case "own_board_energy":
      return (
        move.damage +
        bonus.per *
          board(s.players[seat]).reduce(
            (sum, host) =>
              sum +
              queryEffectiveEnergyUnits(s, host).filter((unit) => unit.includes(bonus.attribute))
                .length,
            0,
          )
      );
    case "opponent_taken_prizes":
      return (
        move.damage + bonus.per * Math.max(0, s.config.rules.prizeCount - remainingPrizes(opponent))
      );
    case "opponent_trait":
      return (
        move.damage +
        (pokemon(s, opponent.active!).ruleTags?.includes(bonus.trait) ? bonus.damage : 0)
      );
    case "own_stadium":
      return move.damage + (s.stadium?.owner === seat ? bonus.damage : 0);
    case "self_energy":
      return (
        move.damage +
        bonus.per *
          queryEffectiveEnergyUnits(s, user).filter((unit) => unit.includes(bonus.attribute)).length
      );
    case "self_counters":
      return move.damage + bonus.per * user.damageCounters;
    case "opponent_bench":
      return move.damage + bonus.per * opponent.bench.length;
    case "both_benches":
      return move.damage + bonus.per * (s.players[seat].bench.length + opponent.bench.length);
    case "opponent_hand_trainers":
      return (
        move.damage +
        bonus.per * opponent.hand.filter((id) => definition(s, id).category === "trainer").length
      );
    case "both_active_energy":
      return (
        move.damage +
        bonus.per *
          (queryEffectiveEnergyUnits(s, user).length +
            queryEffectiveEnergyUnits(s, opponent.active!).length)
      );
    case "opponent_energy":
      return move.damage + bonus.per * queryEffectiveEnergyUnits(s, opponent.active!).length;
    case "extra_energy": {
      // C-18 / D-09: copied damage uses the requirement of the attack actually declared.
      const surplus =
        queryEffectiveEnergyUnits(s, user).length -
        queryEffectiveAttackCost(s, user, declared).length;
      return move.damage + (surplus >= bonus.units ? bonus.damage : 0);
    }
  }
}

export function queryAttackDamageModifiers(s: S, user: E, target: E) {
  const seat = ownerOf(s, target);
  const opponentAttack = ownerOf(s, user) !== seat;
  const traits = pokemon(s, target).ruleTags;
  const used = new Set<string>();
  let reduction = queryEffectiveAbilities(s, target).reduce(
    (sum, a) =>
      sum + (a.damageReduction && "selfOnly" in a.damageReduction ? a.damageReduction.amount : 0),
    0,
  );
  if (opponentAttack) {
    for (const host of board(s.players[seat])) {
      for (const ability of queryEffectiveAbilities(s, host)) {
        const aura = ability.damageReduction;
        if (
          !aura ||
          !("trait" in aura) ||
          !traits?.includes(aura.trait) ||
          (aura.nonStacking && used.has(ability.id))
        )
          continue;
        used.add(ability.id);
        reduction += aura.amount;
      }
    }
  }
  return {
    attacker: opponentAttack
      ? sum(values(s, ownerOf(s, user), "damage_out", user, undefined, target)) +
        (s.players[seat].active === target
          ? board(s.players[ownerOf(s, user)]).reduce(
              (total, ally) =>
                total +
                queryEffectiveAbilities(s, ally).reduce(
                  (subtotal, a) =>
                    subtotal +
                    (a.damageAura?.attribute === pokemon(s, user).attribute
                      ? a.damageAura.amount
                      : 0),
                  0,
                ),
              0,
            )
          : 0) +
        (s.players[seat].active === target && traits
          ? effectiveTools(s, user).reduce((n, a) => {
              const tool = definition(s, a.card);
              const traitBonus = tool.damageToActiveTraits;
              const v = traits.some((t) => ["V", "VSTAR", "VMAX", "V-UNION"].includes(t));
              return (
                n +
                (v ? (tool.damageToActiveV ?? 0) : 0) +
                (traitBonus && traits.some((t) => traitBonus.traits.includes(t))
                  ? traitBonus.amount
                  : 0)
              );
            }, 0)
          : 0)
      : 0,
    defender: delta(s, target, "damage_in") - reduction,
  };
}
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
export function queryEffectiveBenchLimit(s: S, seat: SeatId) {
  const limits = values(s, seat, "bench_limit");
  if (stadium(s) === "shrink") limits.push(4);
  if (
    stadium(s) === "expand" &&
    board(s.players[seat]).some((e) => pokemon(s, e).ruleTags?.includes("tera"))
  )
    limits.push(8);
  return limits.length ? Math.min(...limits) : 5;
}
export function queryEffectiveToolLimit(s: S, e: E) {
  const limits = values(s, ownerOf(s, e), "tool_limit", e);
  if (queryEffectiveAbilities(s, e).some((a) => a.mechanic === "expand_tools")) limits.push(4);
  return limits.length ? Math.min(...limits) : 1;
}
export function overflows(s: S) {
  const tasks: S["pendingOverflows"] = [],
    first = s.overflowFirst ?? s.stadium?.owner ?? s.current;
  for (const seat of [first, other(first)]) {
    const p = s.players[seat],
      excess = p.bench.length - queryEffectiveBenchLimit(s, seat);
    if (excess > 0) tasks.push({ seat, excess, options: p.bench.map((_, i) => i) });
    for (const e of board(p)) {
      const options = e.attachments.flatMap((a, i) => (a.role === "pokemon_tool" ? [i] : []));
      const excess = options.length - queryEffectiveToolLimit(s, e);
      if (excess > 0) tasks.push({ seat, host: e.id, excess, options });
    }
  }
  return tasks;
}
