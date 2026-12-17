import type { EffectNode, Protections } from "../resolution/frame.js";
import type {
  CardDefinitionId,
  GameplayCardId,
  CardPrintId,
  AbilitySlotId,
  EnergyAttributeCode as Energy,
} from "./identity.js";
export const seats = ["A", "B"] as const;
export type SeatId = (typeof seats)[number];
export const other = (s: SeatId): SeatId => (s === "A" ? "B" : "A");
export type ObserverRole =
  { role: "player"; seat: SeatId } | { role: "spectator" | "public_replay" | "verifier" };
export type ZoneName =
  | "hand"
  | "deck"
  | "discard"
  | "active"
  | "bench"
  | "prizes"
  | "attachment"
  | "staging"
  | "lost_zone";
export interface CardPrint {
  printId: CardPrintId;
  gameplayId: GameplayCardId;
}
export interface GameplayCard {
  gameplayId: GameplayCardId;
  definitionId: CardDefinitionId;
  name: string;
}
export interface AbilitySlotDefinition {
  id: AbilitySlotId;
  name: string;
}
export interface AttackSlotDefinition {
  a5Effect?: EffectNode[];
  id: string;
  name: string;
  cost: Energy[];
  damage: number;
}
export type CardDefinition = GameplayCard &
  (
    | {
        category: "pokemon";
        protections?: Protections;
        basic: true;
        hp: number;
        attribute: Energy;
        weakness: { attribute: Energy; factor: number } | null;
        resistance: { attribute: Energy; amount: number } | null;
        retreat: number;
        attacks: AttackSlotDefinition[];
        abilities: AbilitySlotDefinition[];
      }
    | {
        category: "trainer";
        subtype: "item" | "supporter" | "pokemon_tool" | "stadium";
        pairPlayCount?: 2;
        effect: EffectNode[];
        requires: "deck" | "hand_or_deck" | "bench" | "opponent_bench" | "either_bench" | "none";
      }
    | { category: "energy"; basic: true; provides: Energy[] }
  );
export interface MatchRuleset {
  version: string;
  trainerCheck?: boolean;
  deckSize: 60;
  benchSize: 5;
  prizeCount: 6;
  copyLimit: 4;
}
export interface MatchContentBundle {
  version: string;
  prints: Record<number, CardPrint>;
  definitions: Record<string, CardDefinition>;
}
export function lookup(c: MatchContentBundle, id: number) {
  return c.definitions[c.prints[id]!.gameplayId]!;
}
export function attackSlots(d: Extract<CardDefinition, { category: "pokemon" }>) {
  const ids = [...d.attacks, ...d.abilities].map((x) => x.id);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
  return new Map(d.attacks.map((a) => [a.id, a]));
}
// Costs belong to the declaration, never to a branch entered after commitment.
function costFree(node: EffectNode): boolean {
  switch (node.kind) {
    case "pay_discard_cost":
      return false;
    case "conditional":
      return [...node.then, ...(node.otherwise ?? [])].every(costFree);
    case "choose_order":
    case "choose_one":
      return node.branches.every((branch) => branch.every(costFree));
    case "random_branch":
      return [...node.heads, ...node.tails].every(costFree);
    default:
      return !("nodes" in node) || node.nodes.every(costFree);
  }
}
export function mandatoryCost(nodes: EffectNode[]) {
  let total = 0;
  for (const node of nodes) {
    if (node.kind !== "pay_discard_cost") break;
    total += node.count;
  }
  return total;
}
function validCosts(nodes: EffectNode[]) {
  let leading = true;
  return nodes.every((n) => {
    if (n.kind === "pay_discard_cost")
      return leading && Number.isSafeInteger(n.count) && n.count > 0;
    leading = false;
    return costFree(n);
  });
}
export function validateDeck(deck: number[], c: MatchContentBundle, r: MatchRuleset) {
  if (deck.length !== r.deckSize) return false;
  const counts = new Map<string, number>();
  for (const id of deck) {
    if (!Number.isSafeInteger(id) || c.prints[id]?.printId !== id) return false;
    const d = lookup(c, id);
    if (!d || (d.category !== "trainer" && !d.basic) || d.gameplayId !== c.prints[id]!.gameplayId)
      return false;
    if (d.category === "pokemon" || d.category === "trainer") {
      if (
        d.category === "pokemon"
          ? !attackSlots(d) || d.attacks.some((a) => a.a5Effect?.some((node) => !costFree(node)))
          : !validCosts(d.effect)
      )
        return false;
      const count = (counts.get(d.name) ?? 0) + 1;
      if (count > r.copyLimit) return false;
      counts.set(d.name, count);
    } else if (d.category !== "energy") return false;
  }
  return deck.some((id) => lookup(c, id).category === "pokemon");
}
