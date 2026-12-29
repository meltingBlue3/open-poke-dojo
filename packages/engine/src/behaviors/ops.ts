import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { EffectNode, StepResult } from "../resolution/frame.js";
import type { Task } from "../resolution/progress.js";
import type { ConditionSpec } from "../conditions/index.js";

export interface EntityTarget {
  seat: SeatId;
  id: InPlayEntityId;
}
export type ZoneMove = {
  seat: SeatId;
  cards: readonly CardInstanceId[];
  reveal?: "owner" | "actor" | "public" | "none";
} & (
  | {
      from: "hand" | "deck" | "discard" | "lost_zone";
      to: "deck";
      position: "top" | "bottom" | "shuffle" | number;
    }
  | { from: "hand"; to: "discard" | "lost_zone"; cost?: boolean }
  | { from: "deck"; to: "deck"; position: "shuffle_bottom"; reveal?: "none" }
  | { from: "deck" | "discard" | "lost_zone"; to: "hand" | "discard" | "lost_zone" }
  | { from: "deck" | "hand" | "discard"; to: "prize"; slot: number }
  | { from: { prize: number }; to: "hand" | "discard" | "lost_zone" }
);
export type ModifierEffect = Omit<Extract<EffectNode, { kind: "modifier" }>, "kind">;

/** Only validated effect operations. No transaction, journal, raw entity or mutable frame. */
export interface RuleOps {
  readonly zones: {
    discardBlindHandCard(index: number): number;
    revealPrize(slot: number): CardInstanceId;
    holdPrizes(restore: boolean): void;
    move(spec: ZoneMove): number;
    draw(seat: SeatId, count: number): number;
    inspect(seat: SeatId, zone: "hand" | "deck", count?: number): void;
    exchange(
      seat: SeatId,
      a: { prize: number } | { hand: CardInstanceId },
      b: "deck_top" | { prize: number } | { staged: CardInstanceId; shuffle: true },
    ): void;
  };
  readonly board: {
    benchFromZone(
      seat: SeatId,
      from: "deck" | "hand" | "discard",
      cards: readonly CardInstanceId[],
    ): number;
    /** Evolution by an effect uses the printed line. Ordinary hand plays use the evolve action. */
    evolveFromDeck(target: EntityTarget, card: CardInstanceId): boolean;
    /** Validate the complete sequence before consuming any card. Empty selection still shuffles. */
    evolveChain(target: EntityTarget, cards: readonly CardInstanceId[]): boolean;
    /** Fresh and retain create a new Basic. exchange_top swaps compatible evolution layers with the deck. */
    replaceInPlace(
      target: EntityTarget,
      card: CardInstanceId,
      from: "deck" | "hand" | "discard",
      mode: "fresh" | "retain" | "exchange_top",
    ): boolean;
    switchActive(bench: EntityTarget, affected: "active" | "bench"): boolean;
    knockOut(target: EntityTarget): boolean;
    /** Only during A5. Returns the actual D6 damage, including zero for prevention. */
    dealAttackDamage(target: EntityTarget, amount: number): number;
    discardStadium(): boolean;
    devolve(target: EntityTarget, destination?: "hand" | "discard" | "deck"): boolean;
    heal(target: EntityTarget, amount?: number): number;
    detach(
      target: EntityTarget,
      card: CardInstanceId,
      destination?: "discard" | "lost_zone" | "hand" | "deck_shuffle",
    ): number;
    attach(
      target: EntityTarget,
      card: CardInstanceId,
      from: "discard" | "deck" | "hand" | { prize: number },
    ): number;
    /** Resolve all protections on the same board. Caller shuffles after the batch. */
    returnGroupsToDeckBottom(seat: SeatId, ids: readonly InPlayEntityId[]): number;
    /** deck shuffles immediately. deck_bottom keeps the group intact until an explicit shuffle. */
    leavePlay(
      target: EntityTarget,
      destination: "hand" | "deck" | "deck_bottom" | "discard" | "lost_zone",
      keepAttachments?: boolean,
    ): { blocked: boolean };
    dealEffectCounters(target: EntityTarget, count: number): number;
    moveCounters(from: EntityTarget, to: EntityTarget, count: number): { blocked: boolean };
    transfer(from: EntityTarget, to: EntityTarget, card: CardInstanceId): boolean;
    clearConditions(target: EntityTarget, only?: "poison"): void;
    applyCondition(seat: SeatId, spec: ConditionSpec): void;
  };
  readonly modifiers: {
    add(spec: ModifierEffect): void | { blocked: true };
    lock(kind: "trainer" | "protection" | "survival" | "tails" | "hand" | "trainer_hand"): void;
  };
  readonly flow: {
    flipCoin(purpose: string): boolean;
    shuffle(seat: SeatId, zone?: "deck" | "prizes"): void;
    queueExtraTurn(): void;
    requireEnd(required: boolean): void;
    request(
      task: Extract<Task, { kind: "borrow" | "rps" }> | { kind: "designation" | "discard_energy" },
    ): "yield";
    pause(
      task: { kind: "effect" } | { kind: "effect_counters"; count: number; target: InPlayEntityId },
    ): void;
    complete(result: StepResult): void;
    setStepState(data: Record<string, unknown>): void;
    pushSubFrame(nodes: EffectNode[], target?: InPlayEntityId, remaining?: InPlayEntityId[]): void;
  };
}
