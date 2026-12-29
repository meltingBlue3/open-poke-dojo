import type { EffectSource } from "../modifiers/protection.js";
import type { CardAction } from "../domain/card-action.js";
import type * as Content from "../domain/content.js";
import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, EnergyAttributeCode } from "../domain/identity.js";
import type { Action, Position, InPlayEntityRecord as Host } from "../state/model.js";
import type { EffectNode } from "../resolution/frame.js";
import type { Trigger } from "../triggers/queue.js";
import type { ScriptParams } from "./types.js";

export type DiscardDestination =
  "deck" | "hand" | "lost_zone" | "discard" | "play" | "prize" | "prizes" | "staging";
export type PassiveZone = "prizes" | "discard" | "hand";
export interface ScriptSource {
  readonly params?: ScriptParams | undefined;
  s: Readonly<Position>;
  seat: SeatId;
  card: CardInstanceId;
  zone: "board" | "attachment" | "stadium" | "attack" | PassiveZone;
  host?: Host;
  ability?: Content.AbilitySlotDefinition & { attachment?: number };
}
export type AttackContext = { user: Host; defender: Host; move: Content.AttackSlotDefinition };
export type DamageWindow = "D1" | "D2" | "D3" | "D4" | "D5" | "D6";
export type DamageAdjustment = { delta?: number; prevent?: boolean; consumeAttachment?: true };
export type CheckupChange = {
  poisonCountersDelta?: number;
  blockBurnCure?: boolean;
  sleepCoins?: number;
  healOnSleep?: boolean;
  opponentCounters?: number;
  counters?: number;
};
export type Reaction =
  | { kind: "host_counters"; count: number; source: "trainer" | "ability" }
  | { kind: "switch_host" }
  | { kind: "effects"; nodes: EffectNode[] };
export interface MainActionQuery extends ScriptSource {
  handPlayLocked: boolean;
  remainingHP: (entity: Host) => number;
  action: (targets?: readonly number[]) => CardAction;
}
type Query<Context, Result> = (ctx: ScriptSource & Context) => Result;
type TargetQuery<T> = Query<{ target: Host }, T>;
type TriggerHook<T> = Query<T & { trigger: Trigger }, Reaction | undefined>;
type CostQuery = Pick<AttackContext, "user" | "move"> & { cost: readonly EnergyAttributeCode[] };
type SuppressionTarget = { target: Host; targetSeat: SeatId; slot: Content.AbilitySlotDefinition };
type LockQuery = { actor: SeatId; action: "item" | "tool" | "stadium" | "supporter" | "basic" };
type KnockoutQuery<T> = (
  ctx: ScriptSource & { target: Host; byAttackDamage: boolean; victim: SeatId },
) => T | undefined;
export interface CardHooks {
  readonly legalMainActions?: (
    ctx: MainActionQuery,
  ) => readonly Extract<Action, { kind: "card_action" | "attach_batch" }>[];
  readonly forTag?: Content.RuleTag;
  readonly passiveZones?: readonly PassiveZone[];
  readonly conflictsWith?: readonly string[];
  readonly onQuerySuppression?: Query<SuppressionTarget, boolean>;
  readonly onQueryMaxHp?: TargetQuery<number>;
  readonly onQueryRetreatCost?: TargetQuery<number>;
  readonly onQueryAttackCost?: Query<
    CostQuery,
    EnergyAttributeCode[] | { reduceAny: number } | undefined
  >;
  readonly borrowAttacks?: Query<
    { user: Host; candidate: Content.CardDefinition; from: "bench" | "previous" },
    boolean
  >;
  readonly copyDiscardedTop?: (candidate: Content.CardDefinition) => boolean;
  readonly onQueryCanAttack?: Query<Pick<AttackContext, "user" | "move">, boolean | undefined>;
  readonly allowFirstTurnSupporter?: Query<Record<never, never>, boolean>;
  readonly onQueryWeakness?: TargetQuery<
    { attribute: EnergyAttributeCode; factor: number } | null | undefined
  >;
  readonly onQueryDamagePierce?: Query<AttackContext & { bench: boolean }, boolean | undefined>;
  readonly onQueryDamage?: Query<
    AttackContext & { step: DamageWindow; amount: number },
    DamageAdjustment | undefined
  >;
  readonly onQueryExtraPrizes?: Query<AttackContext, number>;
  readonly onQueryProvidedEnergy?: (ctx: ScriptSource) => EnergyAttributeCode[][] | undefined;
  readonly onQueryHandCost?: (
    s: Readonly<Position>,
    host: Host,
    def: Content.CardDefinition,
    params?: ScriptParams,
  ) => number;
  readonly onQueryHandPlay?: Query<
    { actor: SeatId; candidate: Content.CardDefinition },
    boolean | undefined
  >;
  readonly onQueryEvolution?: Query<
    { target: Host; candidate: Content.CardDefinition; from: "hand" | "deck" },
    { allowTiming?: boolean; allowLine?: boolean } | undefined
  >;
  readonly canLeaveDiscard?: Query<
    { actor: SeatId; candidate: CardInstanceId; to: DiscardDestination; cause: EffectSource },
    boolean | undefined
  >;
  readonly onQueryActionLock?: Query<LockQuery, boolean>;
  readonly onQueryAttackEffectProtection?: TargetQuery<boolean>;
  readonly preservesPoison?: TargetQuery<boolean>;
  readonly wouldMoveZone?: (
    ctx: Pick<ScriptSource, "s" | "card" | "host" | "params"> & { knockout: boolean },
  ) => "discard" | "lost_zone" | "hand" | undefined;
  readonly wouldSurviveLethalHit?: (ctx: ScriptSource & { target: Host; full: boolean }) => boolean;
  readonly wouldKnockOut?: KnockoutQuery<{
    prizeDelta: number;
    oncePerMatch?: true;
    coinKey?: string;
  }>;
  readonly wouldFlipCoin?: Query<{ purpose: string; value: boolean }, boolean | undefined>;
  readonly wouldEnterStadium?: Query<{ incoming: CardInstanceId }, "discard" | undefined>;
  readonly didAttachFromHand?: TriggerHook<{ target: Host; targetSeat: SeatId }>;
  readonly didMoveToActive?: TriggerHook<{ target: Host; targetSeat: SeatId }>;
  readonly didEvolve?: TriggerHook<{ retainedPoison: boolean }>;
  readonly didEnterPlay?: (ctx: ScriptSource) => EffectNode[] | undefined;
  /** Reserve this source's effectExecute at A4. A6 runs it even when the source has since left play. */
  readonly didTakeAttackDamage?: (ctx: ScriptSource & { target: Host; damage: number }) => boolean;
  readonly didDetach?: (ctx: ScriptSource) => "reattach_after_attack" | undefined;
  readonly didKnockOut?: KnockoutQuery<{ draw: number }>;
  readonly onCheckupStep?: (
    ctx: ScriptSource & {
      target: Host;
      targetSeat: SeatId;
      step: "poison" | "sleep" | "burn" | "followup" | "counters";
      hasAbility: boolean;
    },
  ) => CheckupChange | undefined;
  readonly onHostKnockout?: (ctx: ScriptSource) => boolean;
  /** K2, after survival. The source host and the ally hit by the opponent may differ. */
  readonly onKnockoutEnergy?: TargetQuery<boolean>;
  readonly onHostTurnEnd?: (ctx: ScriptSource) => boolean;
  readonly onTurnEnd?: (ctx: ScriptSource) => "discard" | undefined;
  readonly mayReroll?: boolean;
  readonly repeatGrantedAttack?: boolean;
  readonly manualEffect?: (ctx: ScriptSource) => EffectNode[] | undefined;
}
