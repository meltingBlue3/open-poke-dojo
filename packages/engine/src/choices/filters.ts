import {
  canBenchBasic,
  hasRuleBox,
  other,
  seats,
  type CardDefinition,
  type SeatId,
} from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { MatchState, InPlayEntityRecord } from "../state/model.js";
import { board, definition, pokemon, top } from "../state/queries.js";
import type { EnergyAttributeCode } from "../domain/identity.js";
import { protectedTarget, handPlayLocked } from "../modifiers/rules.js";
import { canAttachEnergy } from "../modifiers/index.js";
import type { EffectNode } from "../resolution/frame.js";
import { matchesCardPredicate } from "../domain/predicate.js";
import type { CardFilter } from "../resolution/frame.js";

// Search reads the printed category in the source zone, never a possible in-play role.
export function matchesAny(d: CardDefinition, filters: CardFilter[]) {
  return filters.some((filter) => matchesFilter(d, filter));
}

export function energyAttribute(
  d: CardDefinition,
  step: Extract<EffectNode, { kind: "attach_deck_energy" }>,
) {
  if (d.category !== "energy" || (step.energyName && d.name !== step.energyName)) return;
  if (step.specialOnly) return d.basic ? undefined : 11;
  if (step.anyEnergy && !d.basic) return 11;
  if (!d.basic || !d.provides?.length) return;
  if (step.attribute !== undefined)
    return d.provides.includes(step.attribute) ? step.attribute : undefined;
  return d.provides[0];
}

export type EffectEnergyStep = Extract<EffectNode, { kind: "attach_effect_energy" }>;
export function effectEnergyMatch(d: CardDefinition, step: EffectEnergyStep) {
  return (
    d.category === "energy" &&
    (d.basic || step.anyEnergy === true) &&
    (step.attribute === undefined || d.provides?.includes(step.attribute))
  );
}
export function effectEnergyHosts(
  s: MatchState,
  seat: SeatId,
  step: EffectEnergyStep,
  source?: CardInstanceId,
  iteration?: InPlayEntityId,
) {
  if (step.zone === "hand" && handPlayLocked(s)) return [];
  const p = s.players[seat];
  return board(p).flatMap((host, index) =>
    (step.target === "source"
      ? top(host) === source
      : step.target === "iteration"
        ? host.id === iteration
        : step.target === "bench"
          ? p.bench.includes(host)
          : true) &&
    (step.hostAttribute === undefined || pokemon(s, host).attribute === step.hostAttribute)
      ? [index]
      : [],
  );
}
export function canEffectAttachEnergy(
  s: MatchState,
  seat: SeatId,
  step: EffectEnergyStep,
  source?: CardInstanceId,
) {
  const p = s.players[seat];
  const hosts = effectEnergyHosts(s, seat, step, source);
  return p[step.zone].some(
    (id) =>
      effectEnergyMatch(definition(s, id), step) &&
      hosts.some((i) => canAttachEnergy(s, board(p)[i]!, definition(s, id), step.zone)),
  );
}
export function opponentEnergyIndices(
  s: MatchState,
  seat: SeatId,
  step: Extract<EffectNode, { kind: "discard_opponent_energy" }>,
) {
  const host = s.players[other(seat)].active;
  if (!host || ((s.window === "A4" || s.window === "A5") && attackEffectProtected(s, host)))
    return [];
  return host.attachments.flatMap((a, i) =>
    a.role === "special_energy" || (!step.specialOnly && a.role === "basic_energy") ? [i] : [],
  );
}

function attackEffectProtected(s: MatchState, host: InPlayEntityRecord) {
  return (
    protectedTarget(s, host) ||
    (host.protections?.preventAttackEffects ?? pokemon(s, host).protections?.preventAttackEffects)
  );
}

export function fieldCards(
  s: MatchState,
  step: Extract<EffectNode, { kind: "remove_field_card" }>,
  seat = s.current,
) {
  if (step.scope === "opponent_active") {
    const owner = other(seat),
      entity = s.players[owner].active;
    if (
      !entity ||
      !step.targets.includes("pokemon_tool") ||
      ((s.window === "A4" || s.window === "A5") && attackEffectProtected(s, entity))
    )
      return [];
    return entity.attachments.flatMap((a) =>
      a.role === "pokemon_tool" ? [{ card: a.card, owner, host: 0 }] : [],
    );
  }
  const cards: { card: CardInstanceId; owner: SeatId; host?: number }[] = [];
  if (step.targets.includes("stadium") && s.stadium)
    cards.push({ card: s.stadium.card, owner: s.stadium.owner });
  if (step.targets.includes("pokemon_tool")) {
    for (const owner of seats)
      board(s.players[owner]).forEach((entity, host) => {
        for (const a of entity.attachments)
          if (a.role === "pokemon_tool") cards.push({ card: a.card, owner, host });
      });
  }
  return cards;
}

function matchesPokemonFilter(
  d: Extract<CardDefinition, { category: "pokemon" }>,
  filter: CardFilter,
) {
  switch (filter) {
    case "ultra_beast":
      return !!d.ruleTags?.includes("ultra_beast");
    case "basic_pokemon":
      return d.basic;
    case "water_pokemon":
      return d.attribute === 3;
    case "gx_pokemon":
      return !!d.ruleTags?.includes("GX");
    case "no_rule_pokemon":
      return !hasRuleBox(d);
    case "evolution":
      return !d.basic && d.stage !== "vunion";
    default:
      return filter === "pokemon" || filter === "distinct_pokemon_types";
  }
}
export function matchesFilter(
  d: CardDefinition,
  filter: CardFilter,
  toolsAreItems = false,
): boolean {
  if (filter === "tag_team") return !!d.ruleTags?.includes("tag_team");
  if (d.category === "pokemon") return matchesPokemonFilter(d, filter);
  if (d.category === "energy") {
    // Special Energy that supplies Fire only while attached is not Fire in hand/deck.
    return (
      filter === "energy" ||
      (d.basic &&
        (filter === "basic_energy" || (filter === "fire_energy" && !!d.provides?.includes(2))))
    );
  }
  return (
    d.category === "trainer" &&
    (filter === "trainer" ||
      d.subtype === filter ||
      (filter === "item" && toolsAreItems && d.subtype === "pokemon_tool"))
  );
}

export function recoverMatch(
  s: MatchState,
  card: CardInstanceId,
  n: Extract<EffectNode, { kind: "recover_discard" }>,
  source?: CardInstanceId,
  paid: CardInstanceId[] = [],
) {
  return (
    matchesAny(definition(s, card), n.filters ?? n.buckets.map((b) => b.filter)) &&
    (!n.excludeSourceName || !source || definition(s, card).name !== definition(s, source).name) &&
    (!n.excludePaidCards || !paid.includes(card))
  );
}
export function additionalDiscardChoices(
  s: MatchState,
  seat: SeatId,
  n: Extract<EffectNode, { kind: "additional_discard" }>,
  remaining: number,
  source?: CardInstanceId,
) {
  const p = s.players[seat];
  const base = n.unpaid[0];
  const choices =
    base?.kind === "recover_discard" && !p.discard.some((id) => recoverMatch(s, id, base, source))
      ? []
      : [0];
  if (
    remaining >= n.count &&
    (!n.requires || (n.requires === "deck" ? p.deck.length > 0 : !!p.active?.damageCounters))
  )
    choices.push(1);
  return choices;
}
// Host timing and compatibility are independent of the hidden zone searched.
export function evolutionFromDeckEligible(
  s: MatchState,
  seat: SeatId,
  host: ReturnType<typeof board>[number],
  n: Extract<EffectNode, { kind: "evolve_from_deck" }>,
) {
  return (
    (n.ignoreTiming ||
      (s.players[seat].personalTurns > 1 &&
        host.evolutionEligibleTurn < s.turn &&
        host.enteredPlayTurn < s.turn &&
        host.lastEvolvedTurn !== s.turn)) &&
    Object.values(s.config.content.definitions).some(
      (d) =>
        d.category === "pokemon" &&
        !d.basic &&
        d.evolvesFrom === pokemon(s, host).name &&
        (!n.trait || d.ruleTags?.includes(n.trait)),
    )
  );
}
export function discardBenchMatch(
  d: CardDefinition,
  step: Extract<EffectNode, { kind: "bench_from_discard" }>,
) {
  return (
    d.category === "pokemon" &&
    (step.allowEvolution ? d.stage !== "vunion" && !d.vunionPart && !d.setup : canBenchBasic(d)) &&
    (!step.name || d.name === step.name) &&
    (!step.traits || d.ruleTags?.some((tag) => step.traits!.includes(tag))) &&
    (step.attribute === undefined || d.attribute === step.attribute) &&
    (!step.noRuleBox || !hasRuleBox(d))
  );
}

/** Pokémon V includes VSTAR, VMAX and V-UNION; modern ex, old EX and Prism Star remain eligible. */
export function returnEligible(
  s: MatchState,
  entity: ReturnType<typeof board>[number],
  n: Extract<EffectNode, { kind: "return_pokemon" }>,
  source?: CardInstanceId,
) {
  return (
    (!n.excludeSourceName || !source || pokemon(s, entity).name !== definition(s, source).name) &&
    (!n.excludeVAndGX ||
      !pokemon(s, entity).ruleTags?.some(
        (tag) =>
          tag === "V" || tag === "VMAX" || tag === "VSTAR" || tag === "V-UNION" || tag === "GX",
      ))
  );
}
export function benchMatches(
  s: MatchState,
  entity: ReturnType<typeof board>[number],
  n: Extract<EffectNode, { kind: "switch_active" }>,
) {
  return (
    (!n.benchTraits ||
      !!pokemon(s, entity).ruleTags?.some((tag) => n.benchTraits!.includes(tag))) &&
    (!n.benchPredicate || matchesCardPredicate(pokemon(s, entity), n.benchPredicate, entity))
  );
}
/** Current attachment role and the underlying printed Basic Energy must both match. */
export function movableBasicEnergy(s: MatchState, seat: SeatId, attribute?: EnergyAttributeCode) {
  const hosts = board(s.players[seat]);
  if (hosts.length < 2) return [];
  return hosts.flatMap((host, hostIndex) =>
    host.attachments.flatMap((a) => {
      const d = definition(s, a.card);
      return a.role === "basic_energy" &&
        d.category === "energy" &&
        d.basic &&
        (attribute === undefined || d.provides?.includes(attribute))
        ? [{ card: a.card, host: hostIndex }]
        : [];
    }),
  );
}
