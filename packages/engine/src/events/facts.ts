import type { SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type { Window, MatchResult } from "../state/model.js";
import type { DamageCalculationTrace } from "../damage/pipeline.js";
import type { VictoryFacts } from "../checkpoints/victory.js";
export type RuleEvent =
  | { type: "prizeCapped"; seat: SeatId; knockoutId: number }
  | {
      type: "trainerUsed" | "cardsDiscarded" | "cardsRevealed" | "cardsLost";
      fromHand?: boolean;
      seat: SeatId;
      cards: CardInstanceId[];
    }
  | { type: "deckShuffled" | "switched"; seat: SeatId }
  | {
      type: "effectBlocked" | "damageCountersPlaced";
      seat: SeatId;
      target: InPlayEntityId;
      count: number;
    }
  | { type: "attackDamageRecipients"; targets: InPlayEntityId[] }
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
  | { type: "knockout"; seat: SeatId; card: CardInstanceId; knockoutId: number }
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
  | { type: "attack"; seat: SeatId; attack: string }
  | {
      type: "damage";
      seat: SeatId;
      target: InPlayEntityId;
      trace: DamageCalculationTrace;
      remaining: number;
    }
  | { type: "prize"; knockoutId: number; seat: SeatId; slot: number; card: CardInstanceId }
  | { type: "victory"; facts: VictoryFacts }
  | { type: "result"; result: MatchResult };
