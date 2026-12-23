import {
  canBenchBasic,
  hasRuleBox,
  seats,
  type CardDefinition,
  type SeatId,
} from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { MatchState } from "../state/model.js";
import { board } from "../state/queries.js";
import type { EffectNode } from "../resolution/frame.js";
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

export function fieldCards(
  s: MatchState,
  step: Extract<EffectNode, { kind: "remove_field_card" }>,
) {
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

export function matchesFilter(
  d: CardDefinition,
  filter: CardFilter,
  toolsAreItems = false,
): boolean {
  switch (filter) {
    case "basic_pokemon":
      return d.category === "pokemon" && d.basic;
    case "water_pokemon":
      return d.category === "pokemon" && d.attribute === 3;
    case "item":
      return (
        d.category === "trainer" &&
        (d.subtype === "item" || (toolsAreItems && d.subtype === "pokemon_tool"))
      );
    case "basic_energy":
      return d.category === "energy" && d.basic;
    case "no_rule_pokemon":
      return d.category === "pokemon" && !hasRuleBox(d);
    case "evolution":
      return d.category === "pokemon" && !d.basic && d.stage !== "vunion";
    case "trainer":
    case "pokemon":
    case "energy":
      return d.category === filter;
    default:
      return d.category === "trainer" && d.subtype === filter;
  }
}

export function discardBenchMatch(
  d: CardDefinition,
  step: Extract<EffectNode, { kind: "bench_from_discard" }>,
) {
  return (
    d.category === "pokemon" &&
    (step.allowEvolution ? d.stage !== "vunion" && !d.vunionPart && !d.setup : canBenchBasic(d)) &&
    (!step.name || d.name === step.name) &&
    (step.attribute === undefined || d.attribute === step.attribute) &&
    (!step.noRuleBox || !hasRuleBox(d))
  );
}
