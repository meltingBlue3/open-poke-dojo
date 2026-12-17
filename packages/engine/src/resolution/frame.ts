import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { Window } from "../state/model.js";
export interface Protections {
  preventAttackDamage?: boolean;
  preventAttackEffects?: boolean;
  preventTrainerEffects?: boolean;
  preventSwitch?: boolean;
}
export type Side = "self" | "opponent";
export type EffectNode =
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
      filter?: "pokemon" | "trainer" | "energy";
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
