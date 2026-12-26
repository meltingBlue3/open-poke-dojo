import type { CardAction } from "../domain/card-action.js";
import type {
  RuleTag,
  AbilitySlotDefinition,
  AttackSlotDefinition,
  CardDefinition,
  SeatId,
} from "../domain/content.js";
import type { CardInstanceId, EnergyAttributeCode } from "../domain/identity.js";
import type { Action, Position, InPlayEntityRecord as Host } from "../state/model.js";
import type { EffectNode } from "../resolution/frame.js";
import type { Trigger } from "../triggers/queue.js";

export type PassiveZone = "prizes" | "discard" | "hand";
export interface ScriptSource {
  s: Readonly<Position>;
  seat: SeatId;
  card: CardInstanceId;
  zone: "board" | "attachment" | "stadium" | "attack" | PassiveZone;
  host?: Host;
  ability?: AbilitySlotDefinition & { attachment?: number };
}
export type AttackContext = { user: Host; defender: Host; move: AttackSlotDefinition };
export type DamageWindow = "D1" | "D2" | "D3" | "D4" | "D5" | "D6";
export type DamageAdjustment = { delta?: number; prevent?: boolean };
export type CheckupChange = {
  blockBurnCure?: boolean;
  sleepCoins?: number;
  healOnSleep?: boolean;
  opponentCounters?: number;
  counters?: number;
};
export type Reaction = { kind: "switch_host" } | { kind: "effects"; nodes: EffectNode[] };
export interface MainActionQuery extends ScriptSource {
  handPlayLocked: boolean;
  remainingHP: (entity: Host) => number;
  action: (targets?: readonly number[]) => CardAction;
}
export interface CardHooks {
  readonly legalMainActions?: (
    ctx: MainActionQuery,
  ) => readonly Extract<Action, { kind: "card_action" | "attach_batch" }>[];
  readonly forTag?: RuleTag;
  readonly passiveZones?: readonly PassiveZone[];
  readonly conflictsWith?: readonly string[];
  readonly onQuerySuppression?: (
    ctx: ScriptSource & { target: Host; targetSeat: SeatId; slot: AbilitySlotDefinition },
  ) => boolean;
  readonly onQueryMaxHp?: (ctx: ScriptSource & { target: Host }) => number;
  readonly onQueryRetreatCost?: (ctx: ScriptSource & { target: Host }) => number;
  readonly onQueryAttackCost?: (
    ctx: ScriptSource & {
      user: Host;
      move: AttackSlotDefinition;
      cost: readonly EnergyAttributeCode[];
    },
  ) => EnergyAttributeCode[] | undefined;
  readonly onQueryWeakness?: (
    ctx: ScriptSource & { target: Host },
  ) => { attribute: EnergyAttributeCode; factor: number } | null | undefined;
  readonly onQueryDamage?: (
    ctx: ScriptSource & AttackContext & { step: DamageWindow; amount: number },
  ) => DamageAdjustment | undefined;
  readonly onQueryExtraPrizes?: (ctx: ScriptSource & AttackContext) => number;
  readonly onQueryProvidedEnergy?: (ctx: ScriptSource) => EnergyAttributeCode[][] | undefined;
  readonly onQueryHandCost?: (s: Readonly<Position>, host: Host, def: CardDefinition) => number;
  readonly onQueryActionLock?: (
    ctx: ScriptSource & {
      actor: SeatId;
      action: "item" | "tool" | "stadium" | "supporter" | "basic";
    },
  ) => boolean;
  readonly preservesPoison?: (ctx: ScriptSource & { target: Host }) => boolean;
  readonly wouldMoveZone?: (ctx: {
    s: Readonly<Position>;
    card: CardInstanceId;
    host?: Host;
    knockout: boolean;
  }) => "discard" | "lost_zone" | "hand" | undefined;
  readonly wouldSurviveLethalHit?: (ctx: ScriptSource & { target: Host; full: boolean }) => boolean;
  readonly wouldKnockOut?: (
    ctx: ScriptSource & { target: Host; byAttackDamage: boolean; victim: SeatId },
  ) => { prizeDelta: number } | undefined;
  readonly wouldFlipCoin?: (
    ctx: ScriptSource & { purpose: string; value: boolean },
  ) => boolean | undefined;
  readonly wouldEnterStadium?: (
    ctx: ScriptSource & { incoming: CardInstanceId },
  ) => "discard" | undefined;
  readonly didAttachFromHand?: (ctx: ScriptSource & { trigger: Trigger }) => Reaction | undefined;
  readonly didEvolve?: (
    ctx: ScriptSource & { trigger: Trigger; retainedPoison: boolean },
  ) => Reaction | undefined;
  readonly didEnterPlay?: (ctx: ScriptSource) => EffectNode[] | undefined;
  /** Reserve this source's effectExecute at A4. A6 runs it even when the source has since left play. */
  readonly didTakeAttackDamage?: (ctx: ScriptSource & { target: Host; damage: number }) => boolean;
  readonly didDetach?: (ctx: ScriptSource) => "reattach_after_attack" | undefined;
  readonly didKnockOut?: (
    ctx: ScriptSource & { target: Host; byAttackDamage: boolean; victim: SeatId },
  ) => { draw: number } | undefined;
  readonly onCheckupStep?: (
    ctx: ScriptSource & {
      target: Host;
      targetSeat: SeatId;
      step: "sleep" | "burn" | "followup" | "counters";
      hasAbility: boolean;
    },
  ) => CheckupChange | undefined;
  readonly onTurnEnd?: (ctx: ScriptSource) => "discard" | undefined;
  readonly mayReroll?: boolean;
  readonly repeatGrantedAttack?: boolean;
  readonly manualEffect?: (ctx: ScriptSource) => EffectNode[] | undefined;
}
