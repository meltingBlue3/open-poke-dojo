import * as predicate from "../domain/predicate.js";
import { readView } from "../behaviors/view.js";
import { getCardScript } from "../behaviors/registry.js";
import * as content from "../domain/content.js";
import type * as Id from "../domain/identity.js";
import type { Position as S, InPlayEntityRecord as E, AttachmentRecord } from "../state/model.js";
import { board, pokemon, definition, top } from "../state/board.js";
export const MODIFIER_KINDS = Object.freeze([
  "damage_out",
  "damage_in",
  "prevent_attack_damage",
  "max_hp",
  "retreat_delta",
  "bench_limit",
  "tool_limit",
  "suppress_abilities",
  "suppress_special_energy",
  "cannot_attack",
  "attack_coin_flip",
  "attack_cost_delta",
  "remove_weakness",
  "cannot_retreat",
  "cannot_play_stadium",
  "cannot_attach_special_energy",
  "cannot_play_item",
  "delayed_knockout",
  "attack_damage_prize",
  "retaliate_counters",
  "extra_prize",
  "zero_prize",
] as const);
export function validTimedModifier({
  kind,
  value,
  scope,
  duration,
}: Pick<ActiveModifier, "kind" | "value" | "scope" | "duration">) {
  if (!["attack_coin_flip", "attack_cost_delta", "remove_weakness"].includes(kind)) return true;
  return (
    scope === "entity" &&
    MODIFIER_DURATIONS.includes(duration) &&
    duration.startsWith("until_end") &&
    (kind === "attack_cost_delta"
      ? Number.isSafeInteger(value) && value !== 0 && Math.abs(value) <= 60
      : value === 1)
  );
}
export const MODIFIER_SCOPES = Object.freeze([
  "entity",
  "seat",
  "global",
  "active",
  "bench",
] as const);
export const MODIFIER_DURATIONS = Object.freeze([
  "while_in_play",
  "while_active",
  "until_end_of_own_turn",
  "until_end_of_opponent_next_turn",
  "until_end_of_next_turn_of",
  "until_match_end",
  "until_attack_end",
] as const);
export interface ActiveModifier {
  id: string;
  sourceEntityId?: Id.InPlayEntityId;
  sourceCardId: Id.CardInstanceId;
  owner: content.SeatId;
  target?: Id.InPlayEntityId;
  seat?: content.SeatId;
  scope: (typeof MODIFIER_SCOPES)[number];
  kind: (typeof MODIFIER_KINDS)[number];
  value: number;
  filter?: {
    basic?: boolean;
    ruleBox?: boolean;
    requireTrait?: content.RuleTag;
    excludeTrait?: content.RuleTag;
    excludeSlotId?: string;
    attackSlotId?: string;
    pokemonType?: Id.EnergyAttributeCode;
    opponentActiveOnly?: boolean;
    defender?: predicate.CardPredicate;
    attackerPredicate?: predicate.CardPredicate;
    opponentAttackOnly?: boolean;
    sourceSlotId?: string;
  };
  duration: (typeof MODIFIER_DURATIONS)[number];
  nextTurnOf?: content.SeatId;
  expires?: { seat: content.SeatId; turn: number };
  attackApplied?: boolean;
  specialText?: boolean;
}
// Bind semantic deadlines once at creation. Extra turns advance only their seat.
export function anchorModifier(s: S, m: ActiveModifier): ActiveModifier {
  const { duration, owner } = m;
  if (["while_active", "while_in_play", "until_match_end", "until_attack_end"].includes(duration))
    return { ...m };
  const seat =
    duration === "until_end_of_opponent_next_turn"
      ? content.other(owner)
      : duration === "until_end_of_next_turn_of"
        ? (m.nextTurnOf ?? owner)
        : owner;
  const current = duration === "until_end_of_own_turn" && s.current === owner;
  return { ...m, expires: { seat, turn: s.players[seat].personalTurns + Number(!current) } };
}
export const ownerOf = (s: S, e: E) => s.instances[top(e)]!.owner;
export const stadium = (s: S) => s.stadium && definition(s, s.stadium.card).stadiumRule;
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
function appliesToScope(s: S, m: ActiveModifier, seat: content.SeatId, e?: E) {
  switch (m.scope) {
    case "seat":
      return (m.seat ?? m.owner) === seat;
    case "entity":
      return !!e && (m.target ?? m.sourceEntityId) === e.id;
    case "active":
      return e === s.players[seat].active;
    case "bench":
      return !!e && s.players[seat].bench.includes(e);
    case "global":
      return true;
  }
}
type Filter = NonNullable<ActiveModifier["filter"]>;
function matchesHost(s: S, e: E, f: Filter) {
  const d = pokemon(s, e);
  return (
    (f.basic === undefined || d.basic === f.basic) &&
    (f.ruleBox === undefined || content.hasRuleBox(d) === f.ruleBox) &&
    (!f.requireTrait || !!d.ruleTags?.includes(f.requireTrait)) &&
    (!f.excludeTrait || !d.ruleTags?.includes(f.excludeTrait)) &&
    (!f.pokemonType || d.attribute === f.pokemonType)
  );
}
function matchesFilter(
  s: S,
  m: ActiveModifier,
  seat: content.SeatId,
  e?: E,
  slot?: string,
  recipient?: E,
) {
  const f = m.filter;
  if (!f) return true;
  if (f.excludeSlotId && slot === f.excludeSlotId) return false;
  if (f.attackSlotId && f.attackSlotId !== slot) return false;
  if (f.opponentActiveOnly && recipient !== s.players[content.other(seat)].active) return false;
  if (
    f.defender &&
    (!recipient || !predicate.matchesCardPredicate(pokemon(s, recipient), f.defender, recipient))
  )
    return false;
  if (
    f.sourceSlotId &&
    !board(s.players[m.owner]).some(
      (x) =>
        x.id === m.sourceEntityId && pokemon(s, x).abilities.some((a) => a.id === f.sourceSlotId),
    )
  )
    return false;
  return !e || matchesHost(s, e, f);
}
/** Attack-context filters are never inferred from the protected host. */
function matchesAttacker(s: S, seat: content.SeatId, f: Filter | undefined, attacker?: E) {
  if (
    f?.opponentAttackOnly &&
    (!attacker || s.current === seat || ownerOf(s, attacker) !== s.current)
  )
    return false;
  return (
    !f?.attackerPredicate ||
    (!!attacker &&
      predicate.matchesCardPredicate(pokemon(s, attacker), f.attackerPredicate, attacker))
  );
}
export function values(
  s: S,
  seat: content.SeatId,
  kind: ActiveModifier["kind"],
  e?: E,
  slot?: string,
  recipient?: E,
  attacker?: E,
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
      return (
        appliesToScope(s, m, seat, e) &&
        matchesFilter(s, m, seat, e, slot, recipient) &&
        matchesAttacker(s, seat, m.filter, attacker)
      );
    })
    .map((m) => m.value);
}
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
export const delta = (s: S, e: E, k: ActiveModifier["kind"]) => sum(values(s, ownerOf(s, e), k, e));
export const tools = (e: E) => e.attachments.filter((a) => a.role === "pokemon_tool");
// A silenced Tool still occupies its slot and is still discarded with its host.
export const effectiveTools = (s: S, e: E) => (toolsSuppressed(s) ? [] : tools(e));
export const suppressed = (s: S, e: E) =>
  stadium(s) === "suppress_energy" || !!delta(s, e, "suppress_special_energy");
export function canAttachEnergy(
  s: S,
  e: E,
  d: content.CardDefinition,
  originZone: "hand" | "deck" | "discard" | "attachment" = "deck",
) {
  if (d.category !== "energy") return false;
  // Suppression begins only after a special Energy is in play. It cannot
  // waive a hand attachment cost or let a non-matching host receive a new
  // restricted Energy. Movement of an already attached card is different.
  if (d.basic || originZone === "attachment") return true;
  const seat = ownerOf(s, e);
  if (originZone === "hand" && values(s, seat, "cannot_attach_special_energy", e).length)
    return false;
  const profile = d.energyProfile;
  if (profile && !predicate.matchesEnergyHost(pokemon(s, e), profile, e)) return false;
  return originZone !== "hand" || s.players[seat].hand.length > handAttachmentCost(s, e, d);
}
export function handAttachmentCost(s: S, host: E, def: content.CardDefinition) {
  const hook = def.script && getCardScript(def.script, s.behaviors).onQueryHandCost;
  if (!hook) return 0;
  const view = readView({ s, host, def, params: content.scriptParams(def.script) });
  const cost = hook(view.s, view.host, view.def, view.params);
  if (!Number.isSafeInteger(cost) || cost < 0) throw Error("invalid hand attachment cost");
  return cost;
}
export function protectsFromAbility(s: S, e: E, source: content.SeatId) {
  return (
    source !== ownerOf(s, e) &&
    !suppressed(s, e) &&
    e.attachments.some(
      (a) => a.role === "special_energy" && definition(s, a.card).energyProfile?.protectAbilities,
    )
  );
}
export function attachmentUnits(s: S, e: E, a: AttachmentRecord): Id.EnergyAttributeCode[][] {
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
  if (d.script) {
    const units = getCardScript(d.script, s.behaviors).onQueryProvidedEnergy?.(
      readView({
        s,
        host: e,
        card: a.card,
        seat,
        zone: "attachment" as const,
        params: content.scriptParams(d.script),
      }),
    );
    if (units) return units.map((x) => [...x]);
  }
  return p
    ? p.units.map((u) => [...u])
    : d.category === "energy"
      ? (d.provides?.map((x) => [x]) ?? [])
      : [];
}
export const queryEffectiveEnergyUnits = (s: S, e: E) =>
  e.attachments.flatMap((a) => attachmentUnits(s, e, a));

/** A4 attachment eligibility; A6 uses the reserved witness even after lethal damage. */
export function queryDamageResponseCards(s: S, e: E) {
  const energy = suppressed(s, e)
    ? []
    : e.attachments.filter(
        (a) =>
          a.role === "special_energy" &&
          definition(s, a.card).energyProfile?.onActiveAttackDamageAttribute ===
            pokemon(s, e).attribute,
      );
  return [...effectiveTools(s, e), ...energy]
    .filter((a) => definition(s, a.card).onActiveAttackDamage?.length)
    .map((a) => a.card);
}

export function damageResponseTarget(s: S, card: Id.CardInstanceId) {
  return definition(s, card).energyProfile?.onActiveAttackDamageAttribute !== undefined
    ? s.progress.strike?.user
    : undefined;
}
