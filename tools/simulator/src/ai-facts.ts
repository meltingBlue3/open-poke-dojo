import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import {
  scriptId,
  type EffectNode,
  type CardDefinition,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
function energyType(card: CardDefinition) {
  return card.category === "energy" ? (card.provides?.[0] ?? 11) : undefined;
}
// Only look up public traits for a print visible in this seat's current projection.
function tactic(card: CardDefinition) {
  if (card.category !== "trainer") return;
  if (card.candy) return "evolution";
  for (const n of card.effect) {
    if (
      n.kind === "move_hand" &&
      n.count === "all" &&
      card.effect.some((x) => x.kind === "draw_cards")
    )
      return scriptId(card.script) === "std.opening-supporter" ? "openingRefresh" : "refresh";
    if (n.kind === "switch_active") return n.side === "self" ? "switch" : "gust";
    if (n.kind === "recover_discard")
      return n.filters?.length === 1 && n.filters.includes("basic_energy")
        ? "energyRecovery"
        : "recovery";
    const purpose = resourceTactic(n);
    if (purpose) return purpose;
  }
}
function resourceTactic(n: EffectNode) {
  if (n.kind === "search_deck") {
    if (n.filter === "bench_basic" || n.filter === "basic_pokemon") return "basicSearch";
    return n.filter === "basic_energy" ? "energySearch" : "search";
  }
  if (n.kind === "draw_cards") return "draw";
  if (n.kind === "look_top" || (n.kind === "behavior" && n.id === "w2.bug")) return "search";
  if (n.kind === "attach_deck_energy") return "accelerate";
  if (n.kind === "evolve_from_deck") return "evolution";
}
export function policyFacts(content: MatchContentBundle) {
  return (id: string) => {
    const print = content.prints[id];
    if (!print) return;
    const card = content.definitions[print.gameplayId];
    if (!card) return;
    const mon = card.category === "pokemon" ? card : card.asPokemon;
    const moves = mon?.attacks ?? card.grantedAttacks ?? [];
    const preferred = moves.reduce<(typeof moves)[number] | undefined>(
      (best, move) => (!best || move.damage > best.damage ? move : best),
      undefined,
    );
    return {
      name: card.name,
      energy: card.category === "energy",
      needsStadium: moves.some((m) => scriptId(m.script) === "std.fail-without-stadium"),
      disrupt: moves.some((m) =>
        m.a5Effect?.some(
          (n) =>
            n.kind === "optional" &&
            n.nodes.some((x) => x.kind === "behavior" && x.id === "std.transfer-opponent-active"),
        ),
      ),
      triggers: mon?.abilities.flatMap((a) =>
        a.activation && a.activation.trigger !== "manual"
          ? a.activation.effect.flatMap((n) =>
              n.kind === "optional" ? n.nodes.map((x) => x.kind) : [],
            )
          : [],
      ),
      discardBonus: moves.find(
        (m) =>
          m.preDamageCount &&
          m.preDamageEffect?.some(
            (n) => n.kind === "behavior" && n.id === "std.discard-bench-energy-count",
          ),
      ),

      skipFrom: mon?.skipFrom,
      entry: mon?.abilities.some((a) =>
        ["std.entry-opposing-counters", "std.entry-gather-fire"].includes(scriptId(a.script) ?? ""),
      ),
      abilities: mon?.abilities.map((a) => {
        const effects = a.activation?.effect ?? [];
        return {
          slot: a.id,
          attach: effects.some(
            (n) =>
              n.kind === "behavior" && DEFAULT_RULE_SCRIPTS.get(n.id)?.tactic === "attach_energy",
          ),
          risky:
            a.activation?.endTurn ||
            effects.some(
              (n) =>
                n.kind === "return_pokemon" ||
                (n.kind === "dependent" && n.nodes.some((x) => x.kind === "return_pokemon")) ||
                (n.kind === "place_counter" && n.target === "source") ||
                (n.kind === "behavior" && n.id === "hand.return-pokemon"),
            ),
          search: effects.some((n) => n.kind === "search_deck"),
          draw: effects.some(
            (n) =>
              n.kind === "draw_cards" ||
              (n.kind === "behavior" && n.id === "std.opening-discard-redraw"),
          ),
          unlimited: a.quota === "unlimited",
        };
      }),
      basic: mon?.basic,
      evolvesFrom: mon?.evolvesFrom,
      attackCost: preferred?.cost,
      preferredAttack: preferred?.id,
      energyTransfers: mon?.abilities.flatMap((a) => {
        const step = a.activation?.effect[0];
        return step?.kind === "behavior" &&
          DEFAULT_RULE_SCRIPTS.get(step.id)?.tactic === "transfer_energy"
          ? [
              {
                slot: a.id,
                attribute:
                  typeof step.params?.attribute === "number" ? step.params.attribute : undefined,
              },
            ]
          : [];
      }),
      selfKnockouts: mon?.abilities
        .filter((a) =>
          a.activation?.effect.some(
            (n) =>
              n.kind === "behavior" && DEFAULT_RULE_SCRIPTS.get(n.id)?.tactic === "self_knockout",
          ),
        )
        .map((a) => a.id),
      attribute: mon?.attribute ?? energyType(card),
      units: card.energyProfile?.units.length,
      trainer: tactic(card),
    };
  };
}
