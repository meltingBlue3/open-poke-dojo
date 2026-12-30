import type { AttackExecution } from "../state/model.js";
import type { DamageResponse } from "../resolution/progress.js";
import { delta } from "../modifiers/active.js";
import type { Trigger } from "../triggers/queue.js";
import type { Position, InPlayEntityRecord, Window, MatchResult } from "../state/model.js";
import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { DamageCalculationTrace } from "../damage/pipeline.js";
import type { VictoryFacts } from "../checkpoints/victory.js";
type Seated<Tag extends string, Fields = unknown> = { type: Tag; seat: SeatId } & Fields;
type StatusCheck = { turn: number; instance: string; target: InPlayEntityId };
type CardList = { cards: CardInstanceId[] };
type CounterTarget = { target: InPlayEntityId; count: number };
export type RuleEvent =
  | Seated<"activation">
  | Seated<"executed", { move: AttackExecution }>
  | { type: "reattachmentScheduled"; card: CardInstanceId; event: number }
  | {
      type: "coinDecision";
      purpose: string;
      cursor: number | null;
      adopted: boolean;
      forced: boolean;
      replacement?: boolean;
    }
  | {
      type: "survival";
      target: InPlayEntityId;
      via: "ability" | "tool" | "protection";
      remaining: number;
    }
  | (StatusCheck & {
      type: "sleepCheck";
      flips: boolean[];
      required: number;
      count: number;
      awake: boolean;
    })
  | (StatusCheck & { type: "burnCheck"; heads: boolean; blocked: boolean; cured: boolean })
  | (StatusCheck & { type: "sleepFollowup"; effect: "heal" | "nightmare" })
  | Seated<"attachBatch", { target: InPlayEntityId; members: CardInstanceId[] }>
  | Seated<"prizeFaceUp" | "prizeDiscarded", { slot: number; card: CardInstanceId }>
  | Seated<"prizeSwap", { i: number; j: number }>
  | Seated<"prizeDeckTopSwapped", { slot: number; old: CardInstanceId; incoming: CardInstanceId }>
  | Seated<"handCardTop" | "handCardInserted" | "handCardBottom">
  | Seated<"deckTopReordered" | "deckSubsetShuffled">
  | Seated<
      "prizesShuffled",
      {
        slots: number[];
        randomIndex: number;
        exchange?: { slot: number; source: CardInstanceId; card: CardInstanceId };
      }
    >
  | Seated<"bonusPrize", { knockoutId: number }>
  | { type: "rpsReveal"; round: number; winner: SeatId | null }
  | Seated<
      "power",
      {
        sourceCardId: CardInstanceId;
        slot: string;
        grantAttachmentId?: string;
        powerKind: "vstar" | "gx";
      }
    >
  | Seated<"returned" | "handPlayed" | "attachmentDeckTop", { card: CardInstanceId }>
  | { type: "checkup"; step: number; unawakened: InPlayEntityId[] }
  | Trigger
  | Seated<"prizeCapped", { knockoutId: number }>
  | Seated<
      "trainerUsed" | "cardsDiscarded" | "cardsRevealed" | "cardsLost",
      CardList & { fromHand?: boolean }
    >
  | Seated<"handCardsBenched" | "handCardsReturned", CardList>
  | Seated<"deckShuffled" | "switched" | "handDeckTopSwapped">
  | Seated<"effectBlocked" | "damageCountersPlaced", CounterTarget>
  | Seated<"damageCountersMoved", CounterTarget & { source: InPlayEntityId }>
  | { type: "attackDamageRecipients"; targets: InPlayEntityId[] }
  | Seated<"damageCountersRemoved", { source: InPlayEntityId; count: number }>
  | Seated<"trainerCheck", { passed: boolean }>
  | Seated<"window", { window: Exclude<Window, "C">; turn: number }>
  | {
      type: "window";
      window: "C";
      turn: number;
      seat: null;
      previousSeat: SeatId;
      nextSeat: SeatId;
    }
  | { type: "choice"; choiceHolder: SeatId }
  | Seated<"prizesPlaced", CardList>
  | Seated<
      "knockout",
      {
        prizes: number;
        origin: Position["checkpointOrigin"];

        card: CardInstanceId;
        knockoutId: number;
        byAttackDamage?: true;
        usedEffects?: string[];
      }
    >
  | { type: "order"; first: SeatId }
  | Seated<"mulligan", { prints: string[]; mutual: boolean }>
  | Seated<"draw", { card: CardInstanceId; source: "opening" | "bonus" | "T1" | "effect" }>
  | Seated<"attach" | "play" | "promote", { card: CardInstanceId }>
  | Seated<"retreat", { discard: CardInstanceId[] }>
  | Seated<"attack", { attack: string; card?: CardInstanceId }>
  | Seated<"cardsInspected", CardList>
  | Seated<"attackCopied", { attack: string; card: CardInstanceId }>
  | Seated<"coinFlipped", { flips: boolean[]; source?: CardInstanceId }>
  | Seated<
      "damage",
      {
        bench?: number;

        target: InPlayEntityId;
        full: boolean;
        lethal: boolean;
        maxHP: number;
        trace: DamageCalculationTrace;
        /** Internal A4 witness for effective attachments eligible to respond in A6. */
        responses?: DamageResponse[];
        retaliationCounters?: number;
        remaining: number;
      }
    >
  | Seated<"prize", { knockoutId: number; slot: number; card: CardInstanceId }>
  | { type: "victory"; facts: VictoryFacts }
  | { type: "result"; result: MatchResult };

export function retaliationWitness(s: Position, seat: SeatId, e: InPlayEntityRecord) {
  const count = seat !== s.current ? delta(s, e, "retaliate_counters") : 0;
  return count > 0 ? { retaliationCounters: count } : {};
}
