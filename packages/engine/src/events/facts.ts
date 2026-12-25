import { delta } from "../modifiers/active.js";
import type { Trigger } from "../triggers/queue.js";
import type { MatchState, InPlayEntityRecord } from "../state/model.js";
import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { Window, MatchResult } from "../state/model.js";
import type { DamageCalculationTrace } from "../damage/pipeline.js";
import type { VictoryFacts } from "../checkpoints/victory.js";
type MatchStateOrigin = MatchState["checkpointOrigin"];
export type RuleEvent =
  | { type: "activation"; seat: SeatId }
  | { type: "boomerang"; card: CardInstanceId; event: number }
  | {
      type: "coinDecision";
      purpose: string;
      cursor: number | null;
      adopted: boolean;
      forced: boolean;
    }
  | {
      type: "survival";
      target: InPlayEntityId;
      via: "ability" | "tool" | "protection";
      remaining: number;
    }
  | {
      type: "sleepCheck";
      turn: number;
      instance: string;
      target: InPlayEntityId;
      flips: boolean[];
      required: number;
      count: number;
      awake: boolean;
    }
  | {
      type: "burnCheck";
      turn: number;
      instance: string;
      target: InPlayEntityId;
      heads: boolean;
      blocked: boolean;
      cured: boolean;
    }
  | {
      type: "sleepFollowup";
      turn: number;
      instance: string;
      target: InPlayEntityId;
      effect: "heal" | "nightmare";
    }
  | { type: "attachBatch"; seat: SeatId; target: InPlayEntityId; members: CardInstanceId[] }
  | { type: "prizeFaceUp" | "prizeDiscarded"; seat: SeatId; slot: number; card: CardInstanceId }
  | { type: "prizeSwap"; seat: SeatId; i: number; j: number }
  | {
      type: "prizesShuffled";
      seat: SeatId;
      slots: number[];
      randomIndex: number;
      exchange?: { slot: number; source: CardInstanceId; card: CardInstanceId };
    }
  | { type: "bonusPrize"; seat: SeatId; knockoutId: number }
  | { type: "rpsReveal"; round: number; winner: SeatId | null }
  | {
      type: "power";
      seat: SeatId;
      sourceCardId: CardInstanceId;
      slot: string;
      grantAttachmentId?: string;
      powerKind: "vstar" | "gx";
    }
  | { type: "returned" | "handPlayed" | "attachmentDeckTop"; seat: SeatId; card: CardInstanceId }
  | { type: "checkup"; step: number; unawakened: InPlayEntityId[] }
  | Trigger
  | { type: "prizeCapped"; seat: SeatId; knockoutId: number }
  | {
      type: "trainerUsed" | "cardsDiscarded" | "cardsRevealed" | "cardsLost";
      fromHand?: boolean;
      seat: SeatId;
      cards: CardInstanceId[];
    }
  | { type: "handCardsBenched"; seat: SeatId; cards: CardInstanceId[] }
  | { type: "handCardsReturned"; seat: SeatId; cards: CardInstanceId[] }
  | { type: "deckShuffled" | "switched" | "handDeckTopSwapped"; seat: SeatId }
  | {
      type: "effectBlocked" | "damageCountersPlaced";
      seat: SeatId;
      target: InPlayEntityId;
      count: number;
    }
  | {
      type: "damageCountersMoved";
      seat: SeatId;
      source: InPlayEntityId;
      target: InPlayEntityId;
      count: number;
    }
  | { type: "attackDamageRecipients"; targets: InPlayEntityId[] }
  | { type: "damageCountersRemoved"; seat: SeatId; source: InPlayEntityId; count: number }
  | { type: "trainerCheck"; seat: SeatId; passed: boolean }
  | { type: "window"; window: Exclude<Window, "C">; turn: number; seat: SeatId }
  | {
      type: "window";
      window: "C";
      turn: number;
      seat: null;
      previousSeat: SeatId;
      nextSeat: SeatId;
    }
  | { type: "choice"; choiceHolder: SeatId }
  | { type: "prizesPlaced"; seat: SeatId; cards: CardInstanceId[] }
  | {
      type: "knockout";
      prizes: number;
      origin: MatchStateOrigin;
      seat: SeatId;
      card: CardInstanceId;
      knockoutId: number;
      byAttackDamage?: true;
    }
  | { type: "order"; first: SeatId }
  | { type: "mulligan"; seat: SeatId; prints: number[]; mutual: boolean }
  | {
      type: "draw";
      seat: SeatId;
      card: CardInstanceId;
      source: "opening" | "bonus" | "T1" | "effect";
    }
  | { type: "attach" | "play" | "promote"; seat: SeatId; card: CardInstanceId }
  | { type: "retreat"; seat: SeatId; discard: CardInstanceId[] }
  | { type: "attack"; seat: SeatId; attack: string; card?: CardInstanceId }
  | { type: "cardsInspected"; seat: SeatId; cards: CardInstanceId[] }
  | { type: "attackCopied"; seat: SeatId; attack: string; card: CardInstanceId }
  | { type: "coinFlipped"; seat: SeatId; flips: boolean[]; source?: CardInstanceId }
  | {
      type: "damage";
      bench?: number;
      seat: SeatId;
      target: InPlayEntityId;
      full: boolean;
      lethal: boolean;
      maxHP: number;
      trace: DamageCalculationTrace;
      /** Internal A4 witness for effective attachments eligible to respond in A6. */
      responseTools?: CardInstanceId[];
      retaliationCounters?: number;
      remaining: number;
    }
  | { type: "prize"; knockoutId: number; seat: SeatId; slot: number; card: CardInstanceId }
  | { type: "victory"; facts: VictoryFacts }
  | { type: "result"; result: MatchResult };

export function retaliationWitness(s: MatchState, seat: SeatId, e: InPlayEntityRecord) {
  const count = seat !== s.current ? delta(s, e, "retaliate_counters") : 0;
  return count > 0 ? { retaliationCounters: count } : {};
}
