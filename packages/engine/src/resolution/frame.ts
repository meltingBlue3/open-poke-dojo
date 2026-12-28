import type { CardPredicate } from "../domain/predicate.js";
import type { BoardMatchCondition } from "../domain/expr.js";
import type { ActiveModifier } from "../modifiers/index.js";
import type { ConditionSpec } from "../conditions/index.js";
import type { SeatId, RuleTag } from "../domain/content.js";
import type {
  CardInstanceId,
  FormId,
  InPlayEntityId,
  EnergyAttributeCode,
} from "../domain/identity.js";
import type { Window } from "../state/model.js";
export interface Protections {
  preventAttackDamage?: boolean;
  preventAttackEffects?: boolean;
  preventTrainerEffects?: boolean;
  blockBurnCure?: boolean;
  preventSwitch?: boolean;
}
export const EFFECT_SIDES = Object.freeze(["self", "opponent"] as const);
export type Side = (typeof EFFECT_SIDES)[number];
export const DRAW_SIDES = Object.freeze([...EFFECT_SIDES, "both"] as const);
// These categories are mutually exclusive by printed identity.
export const searchBuckets = Object.freeze([
  "item",
  "pokemon_tool",
  "supporter",
  "stadium",
  "evolution",
  "water_pokemon",
  "energy",
  "pokemon",
] as const);
export type SearchBucket = (typeof searchBuckets)[number];
export const CARD_FILTERS = Object.freeze([
  ...searchBuckets,
  "tag_team",
  "ultra_beast",
  "fire_energy",
  "distinct_pokemon_types",
  "trainer",
  "basic_energy",
  "gx_pokemon",
  "basic_pokemon",
  "no_rule_pokemon",
] as const);
export type CardFilter = (typeof CARD_FILTERS)[number];
export type HandCost = {
  kind: "pay_discard_cost";
  destination?: "lost_zone";
  count: number;
  filter?: "energy" | "fire_energy" | "item";
  predicate?: CardPredicate;
};
export type EffectNode =
  | { kind: "behavior"; id: string; params?: Record<string, string | number | boolean> }
  | {
      kind: "heal";
      target: "source" | "own_board" | "active" | "bench";
      amount: number | "all";
      count?: number;
    }
  | ({ kind: "discard_attached_energy" } & (
      | { target: "source" | "board"; attribute: EnergyAttributeCode; count: "all" | "any" }
      | { target: "active"; count: number | "all" }
      | {
          target: "opponent_active";
          count?: number | "all";
          specialOnly?: boolean;
          destination?: "discard" | "deck_top";
        }
    ))
  | {
      kind: "attach_effect_energy";
      zone: "hand" | "discard";
      max: number;
      min?: number;
      attribute?: EnergyAttributeCode;
      target: "source" | "bench" | "board" | "iteration";
      hostAttribute?: EnergyAttributeCode;
      sameHost?: boolean;
      anyEnergy?: boolean;
      optional?: boolean;
    }
  | ({ kind: "inspect_hand" } & (
      | { destination: "bench" }
      | { destination: "discard"; predicate: CardPredicate; max: number | "all" }
    ))
  | {
      kind: "return_pokemon";
      target?: "source";
      destination?: "deck" | "discard";
      excludeVAndGX?: boolean;
      keepAttachments?: boolean;
      excludeSourceName?: boolean;
    }
  | { kind: "coins"; count: number; offerAfter?: number; designated?: boolean; forced?: boolean }
  | {
      kind: "modifier";
      side: Side;
      modifier: Pick<
        ActiveModifier,
        "kind" | "scope" | "duration" | "value" | "filter" | "nextTurnOf"
      >;
    }
  | { kind: "condition"; spec: ConditionSpec; side: Side }
  | {
      kind: "sequence";
      repeat?: number;
      forEach?: Side;
      nodes: EffectNode[];
      iterationTarget?: InPlayEntityId;
      remainingIterationTargets?: InPlayEntityId[];
    }
  | {
      kind: "conditional";
      condition: "has_hand" | "has_deck" | "has_bench" | BoardMatchCondition;
      then: EffectNode[];
      otherwise?: EffectNode[];
    }
  | { kind: "optional"; nodes: EffectNode[]; usageGroup?: string }
  | { kind: "choose"; branches: EffectNode[][]; orderAll?: boolean; onlyAvailable?: boolean }
  | { kind: "random_branch"; heads: EffectNode[]; tails: EffectNode[] }
  | { kind: "dependent"; step: number; nodes: EffectNode[]; useSelectedTarget?: boolean }
  | {
      kind: "additional_discard";
      count: number;
      requires?: "deck" | "damaged_active";
      unpaid: EffectNode[];
      paid: EffectNode[];
    }
  | HandCost
  | {
      kind: "remove_field_card";
      targets: ("pokemon_tool" | "stadium")[];
      scope?: "opponent_active";
      all?: boolean;
      max?: number;
      destination: "discard" | "lost_zone";
    }
  | {
      kind: "look_top";
      side?: Side;
      reorder?: true;
      count: number;
      pickCount?: number;
      filter?: "supporter" | "item" | "trainer";
      predicate?: CardPredicate;
      remainderDestination?: "bottom" | "deck_shuffle" | "lost_zone" | "discard";
      discardAndDraw?: boolean;
    }
  | {
      kind: "attach_deck_energy";
      max: number;
      attribute?: EnergyAttributeCode;
      namePrefix?: string;
      distinctAttributes?: boolean;
      lookTop?: number;
      remainderDestination?: "deck_shuffle";
      revealTop?: boolean;
      hostZone?: "board" | "bench";
      toSource?: boolean;
      specialOnly?: boolean;
      anyEnergy?: boolean;
      sameHost?: boolean;
      distinctTargets?: boolean;
      hostTrait?: RuleTag;
      hostPredicate?: CardPredicate;
      energyName?: string;
    }
  | {
      kind: "draw_cards";
      side?: (typeof DRAW_SIDES)[number];
      count:
        | number
        | "remaining_prizes"
        | { untilHand: number }
        | { untilOwnTrait: RuleTag }
        | { whenRemaining: number; then: number; otherwise: number };
    }
  | ({
      kind: "search_deck";
      predicate?: CardPredicate;
      allowZero?: boolean;
      upTo?: boolean;
      reveal?: boolean;
      destination?: "deck_top";
      namePrefix?: string;
      secondPlayersFirstTurnMax?: number;
    } & (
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
  | {
      kind: "evolve_from_deck";
      trait?: RuleTag;
      target?: "board" | "source" | "bench";
      max?: number;
      ignoreTiming?: boolean;
    }
  | {
      kind: "bench_from_discard";
      name?: string;
      side?: Side;
      max: number;
      attribute?: EnergyAttributeCode;
      noRuleBox?: boolean;
      allowEvolution?: boolean;
      traits?: RuleTag[];
      exact?: boolean;
      onPlaced?: EffectNode[];
    }
  | ({
      kind: "recover_discard";
      destination: "hand" | "deck" | "deck_top";
      excludeSourceName?: boolean;
      excludePaidCards?: boolean;
      exact?: boolean;
    } & (
      | { filters: CardFilter[]; max: number; buckets?: never }
      | {
          buckets: { filter: "pokemon" | "basic_energy" | "trainer"; max: number }[];
          filters?: never;
          max?: never;
        }
    ))
  | { kind: "shuffle_deck"; reveal?: number }
  | { kind: "shuffle_opponent_hand_cards"; count: number }
  | ({ kind: "move_hand" } & (
      | {
          side?: (typeof DRAW_SIDES)[number];
          destination: "discard" | "bottom" | "deck";
          count: "all";
          min?: never;
          max?: never;
        }
      | { side?: Side; destination: "discard"; count: number; min?: never; max?: never }
      | { side?: Side; destination: "discard"; count?: never; min: number; max: number }
    ))
  | {
      kind: "switch_active";
      side: Side;
      target: "active" | "bench";
      chooser?: Side;
      benchTraits?: RuleTag[];
      benchPredicate?: CardPredicate;
      basicOnly?: boolean;
      healOutgoing?: number;
    }
  | {
      kind: "allocate_damage_counters";
      total: number;
      perTarget?: number;
      fixedPerTarget?: boolean;
      optional?: boolean;
      zone?: "bench" | "board";
    }
  | { kind: "select_cards"; zone: "hand" | "discard" | "bench"; min: number; max: number }
  | { kind: "select_target"; side: Side; zone: "active" | "bench" | "board" }
  | { kind: "move_counters"; max: number; from?: "each" }
  | { kind: "place_counter"; count: number; target?: "source" };
export interface StepResult {
  executed: boolean;
  visibleChange: boolean;
  actualCount: number;
  blocked: boolean;
  selectedCards?: CardInstanceId[];
  selectedTargets?: InPlayEntityId[];
  paidCards?: CardInstanceId[];
}
export type StepState =
  | { kind: "behavior"; id: string; data: Record<string, unknown> }
  | { kind: "attach_deck_energy"; cards: CardInstanceId[]; next: number }
  | { kind: "attach_effect_energy"; cards: CardInstanceId[]; next: number }
  | { kind: "evolve_from_deck"; targets: InPlayEntityId[]; choices: (CardInstanceId | null)[] }
  | { kind: "move_counters"; from: InPlayEntityId; to?: InPlayEntityId }
  | {
      kind: "shuffle_opponent_hand_cards";
      blindSelected?: number[];
      inspectedCards?: CardInstanceId[];
    };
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
  returnTarget: "M" | "A4" | "A6" | "A7" | "parent" | "Z" | "checkpoint";
  stepState?: StepState;
  iterationTarget?: InPlayEntityId;
  remainingIterationTargets?: InPlayEntityId[];
  reaction?:
    | { entity: InPlayEntityId; usage: string; committed?: true }
    | {
        entity: InPlayEntityId;
        attachment: { card: CardInstanceId; form: FormId };
      };
}
