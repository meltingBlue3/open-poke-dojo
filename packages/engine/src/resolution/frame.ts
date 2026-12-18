import type { ActiveModifier } from "../modifiers/index.js";
import type { ConditionSpec } from "../conditions/index.js";
import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { Window } from "../state/model.js";
export interface Protections {
  preventAttackDamage?: boolean;
  preventAttackEffects?: boolean;
  preventTrainerEffects?: boolean;
  blockBurnCure?: boolean;
  preventSwitch?: boolean;
}
export type Side = "self" | "opponent";
export type EffectNode =
  | { kind: "force_tails" | "discard_energy" }
  | { kind: "prize_swap"; i: number; j: number }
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
  | { kind: "extra_turn" | "heal_all" }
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
  | { kind: "pay_discard_cost"; count: number }
  | { kind: "draw_cards"; count: number }
  | {
      kind: "search_deck";
      max: number;
      filter?: "bench_basic" | "pokemon" | "trainer" | "energy";
      reveal?: boolean;
    }
  | { kind: "shuffle_deck" | "discard_hand" }
  | { kind: "switch_active"; side: Side; target: "active" | "bench"; chooser?: Side }
  | { kind: "allocate_damage_counters"; total: number }
  | { kind: "dispose_in_use"; destination?: "discard" | "lost_zone" }
  | { kind: "select_cards"; zone: "hand" | "discard" | "bench"; min: number; max: number }
  | { kind: "select_target"; side: Side; zone: "active" | "bench" | "board" }
  | { kind: "reveal_shuffle"; count: number }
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
  iterationTarget?: InPlayEntityId;
}
