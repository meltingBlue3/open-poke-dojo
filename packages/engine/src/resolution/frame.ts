import type { ActiveModifier } from "../modifiers/index.js";
import type { ConditionSpec } from "../conditions/index.js";
import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId, EnergyAttributeCode } from "../domain/identity.js";
import type { Window } from "../state/model.js";
export interface Protections {
  preventAttackDamage?: boolean;
  preventAttackEffects?: boolean;
  preventTrainerEffects?: boolean;
  blockBurnCure?: boolean;
  preventSwitch?: boolean;
}
export type Side = "self" | "opponent";
// These categories are mutually exclusive by printed identity.
export const searchBuckets = [
  "item",
  "pokemon_tool",
  "supporter",
  "stadium",
  "evolution",
  "energy",
] as const;
export type SearchBucket = (typeof searchBuckets)[number];
export type CardFilter = SearchBucket | "pokemon" | "trainer" | "basic_energy" | "no_rule_pokemon";
export type HandCost = {
  kind: "pay_discard_cost" | "pay_lost_zone_cost";
  count: number;
  filter?: "energy";
};
export type EffectNode =
  | { kind: "force_tails" | "discard_energy" }
  | { kind: "discard_energy_units"; count: number }
  | { kind: "lock_attack" }
  | { kind: "return_pokemon" }
  | { kind: "prize_swap"; i: number; j: number }
  | { kind: "exchange_prize"; filter: "basic_pokemon" }
  | { kind: "reset_prizes" | "restore_prizes" | "transfer_energy" | "return_opponent" }
  | { kind: "rps"; reward: "draw" | "protect" }
  | { kind: "borrow"; from: "own_hand" | "rival_hand" | "rival_discard" }
  | { kind: "end_requirement"; match: "exempt" | "other_exempt" }
  | { kind: "coins"; count: number; offerAfter?: number; designated?: boolean; forced?: boolean }
  | {
      kind:
        "designate" | "trainer_lock" | "gx_survival" | "clear_poison" | "pause" | "return_bench";
    }
  | {
      kind: "modifier";
      side: Side;
      modifier: Pick<
        ActiveModifier,
        "kind" | "scope" | "duration" | "value" | "filter" | "nextTurnOf"
      >;
    }
  | { kind: "condition"; spec: ConditionSpec; side: Side }
  | { kind: "devolve"; destination?: "hand" | "deck" | "discard" }
  | { kind: "extra_turn" | "heal_all" | "clear_conditions" }
  | { kind: "attach_discard"; target: number; index: number }
  | { kind: "detach"; target: number; index: number }
  | { kind: "sequence" | "batch"; nodes: EffectNode[]; iterationTarget?: InPlayEntityId }
  | {
      kind: "conditional";
      condition: "has_hand" | "has_deck" | "has_bench";
      then: EffectNode[];
      otherwise?: EffectNode[];
    }
  | { kind: "optional"; nodes: EffectNode[] }
  | { kind: "choose_one" | "choose_order"; branches: EffectNode[][] }
  | { kind: "repeat"; count: number; nodes: EffectNode[] }
  | { kind: "for_each"; side: Side; nodes: EffectNode[] }
  | { kind: "random_branch"; heads: EffectNode[]; tails: EffectNode[] }
  | { kind: "dependent"; step: number; nodes: EffectNode[] }
  | HandCost
  | {
      kind: "remove_field_card";
      targets: ("pokemon_tool" | "stadium")[];
      destination: "discard" | "lost_zone";
    }
  | {
      kind: "look_top";
      count: number;
      pickCount?: number;
      filter?: "supporter" | "item";
      remainderDestination?: "bottom" | "deck_shuffle" | "lost_zone";
    }
  | { kind: "discard_source" | "shuffle_source" | "shuffle_opponent_hand_card" }
  | {
      kind: "attach_deck_energy";
      max: number;
      attribute?: EnergyAttributeCode;
      namePrefix?: string;
      distinctAttributes?: boolean;
      lookTop?: number;
    }
  | { kind: "return_hand"; side?: Side | "both"; destination: "bottom" | "deck" }
  | {
      kind: "draw_cards";
      side?: Side | "both";
      count:
        | number
        | "remaining_prizes"
        | { untilHand: number }
        | { whenRemaining: number; then: number; otherwise: number };
    }
  | ({ kind: "search_deck"; reveal?: boolean; namePrefix?: string } & (
      | { max: number; filter?: CardFilter; maxHp?: never; buckets?: never }
      | { max: number; filter: "pokemon"; maxHp: number; buckets?: never }
      | {
          max: number;
          filter: "basic_pokemon_or_energy";
          attribute: EnergyAttributeCode;
          buckets?: never;
        }
      | { max: number; filter: "bench_named"; name: string; buckets?: never }
      | { max: number; filter: "bench_basic"; maxHp?: number; noRuleBox?: boolean; buckets?: never }
      | { buckets: SearchBucket[]; filter?: never; max?: never; maxHp?: never }
    ))
  | { kind: "evolve_bench"; max: number }
  | { kind: "bench_from_discard"; name?: string; side?: Side; max: number }
  | ({ kind: "recover_discard"; destination: "hand" | "deck" } & (
      | { filters: CardFilter[]; max: number; buckets?: never }
      | {
          buckets: { filter: "pokemon" | "basic_energy" | "trainer"; max: number }[];
          filters?: never;
          max?: never;
        }
    ))
  | { kind: "shuffle_deck" | "discard_hand" | "knock_out_source" }
  | {
      kind: "switch_active";
      side: Side;
      target: "active" | "bench";
      chooser?: Side;
      basicOnly?: boolean;
      healOutgoing?: number;
    }
  | {
      kind: "allocate_damage_counters";
      total: number;
      perTarget?: number;
      optional?: boolean;
      zone?: "bench" | "board";
    }
  | { kind: "move_counters_from_each"; max: number }
  | { kind: "dispose_in_use"; destination?: "discard" | "lost_zone" }
  | { kind: "select_cards"; zone: "hand" | "discard" | "bench"; min: number; max: number }
  | { kind: "select_target"; side: Side; zone: "active" | "bench" | "board" }
  | { kind: "reveal_shuffle"; count: number }
  | { kind: "move_counters"; max: number }
  | { kind: "place_counter"; count: number };
export interface StepResult {
  executed: boolean;
  visibleChange: boolean;
  actualCount: number;
  blocked: boolean;
  selectedCards?: CardInstanceId[];
  selectedTargets?: InPlayEntityId[];
  paidCards?: CardInstanceId[];
}
export interface ResolutionFrame {
  frameId: string;
  parentFrameId: string | null;
  rootActionId: string;
  sourceCards: CardInstanceId[];
  controller: SeatId;
  actor: SeatId;
  window: Window;
  nodes: EffectNode[];
  stepIndex: number;
  locals: StepResult[];
  costCommitted: boolean;
  disposedSources: { card: CardInstanceId; destination: "discard" | "lost_zone" }[];
  returnTarget: "M" | "A6" | "parent" | "Z" | "checkpoint";
  pendingEnergy?: { cards: CardInstanceId[]; next: number };
  inspected?: CardInstanceId;
  evolution?: { targets: InPlayEntityId[]; choices: (CardInstanceId | null)[] };
  transfer?: { from: InPlayEntityId; to?: InPlayEntityId };
  iterationTarget?: InPlayEntityId;
}
