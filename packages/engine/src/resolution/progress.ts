import type { SeatId } from "../domain/content.js";
import type { ScriptParams } from "../behaviors/types.js";
import type { CardInstanceId, InPlayEntityId, AttachmentId } from "../domain/identity.js";
import type { Action, HandSign } from "../state/model.js";
export interface DamageResponse {
  card: CardInstanceId;
  script?: string;
  params?: ScriptParams;
}
export interface CoinFlipRound {
  flips: {
    replacement?: boolean;
    forced?: boolean;
    raw: boolean | null;
    adopted: boolean;
    cursor: number | null;
  }[];
  invalidated: boolean;
}
export interface CoinFlipGroup {
  source: "attack" | "trainer" | "checkup";
  designation?: boolean;
  groupId: string;
  count: number;
  untilTails?: true;
  offerAfter?: number;
  rounds: CoinFlipRound[];
  activeRoundIndex: number;
  designatedFirstHeads?: boolean;
  forcedOutcome?: boolean;
  rerollPrompted?: boolean;
  rerollUsed?: boolean;
}
export type Task =
  | { kind: "designation" | "discard_energy" | "damage_response_order" }
  | { kind: "second"; moves: string[] }
  | { kind: "switch"; seat: SeatId; move: string }
  | { kind: "copy_attack" | "copy_bench_attack"; move: string }
  | { kind: "damage_target"; move: string; base?: number; chosen?: number[] }
  | { kind: "damage"; move: string; target: InPlayEntityId }
  | { kind: "rps"; round: number; reward: "draw" | "protect" | "damage"; move?: string }
  | { kind: "loan" | "reroll" | "coins" | "effect" | "batch" | "h" | "dream" }
  | { kind: "borrow"; from: "own_hand" | "rival_hand" | "rival_discard"; cards: CardInstanceId[] }
  | { kind: "survive"; target: InPlayEntityId; seat: SeatId; tool: AttachmentId }
  | { kind: "check"; action: Action; card: CardInstanceId; passed?: boolean }
  | { kind: "confusion" | "effect_counters"; count: number; target: InPlayEntityId }
  | {
      kind: "checkup";
      step: number;
      index: number;
      unawakened: InPlayEntityId[];
      flips: boolean[];
      instance?: string;
    };
interface DamageHit {
  target: InPlayEntityId;
  full: boolean;
  lethal: boolean;
  damage: number;
}
export interface SignReveal {
  round: number;
  A: HandSign;
  B: HandSign;
  winner: SeatId | null;
}
export interface Progress {
  activeSince: Record<SeatId, number>;
  /** Present only when the opening includes a Bench suppression source. */
  formSeq?: number;
  reset?: { seat: SeatId; cards: CardInstanceId[] };
  task: Task | null;
  strike?: {
    attack: string;
    lethal: InPlayEntityId[];
    retaliationCounters: number;
    user: InPlayEntityId;
    turn: number;
    count: number;
    granted: boolean;
    discardedTop?: CardInstanceId;
    copied?: { source: CardInstanceId; slot: string };
  };
  attackPrizeBonus?: { target: InPlayEntityId; count: number }[];
  /** Attachment responses reserved when their Active host receives positive attack damage. */
  damageResponses?: DamageResponse[];
  earlierHits?: DamageHit[];
  hit?: DamageHit;
  coinCount: number;
  pendingCoin?: CoinFlipGroup;
  locks: Partial<
    Record<
      "survival" | "trainer" | "protection" | "tails" | "hand" | "trainer_hand",
      { seat: SeatId; turn: number; target?: InPlayEntityId }
    >
  >;
  delayed: { host: InPlayEntityId; card: CardInstanceId; old: AttachmentId; event: number }[];
  borrowed?: { card: CardInstanceId; parent: string; from: string };
  designated?: boolean;
  rerolled?: boolean;
  failureMove?: string;
  supporter?: string;
  ending?: "attack" | "supporter" | "ability" | "pass";
  interrupted?: Task;
  concealed?: {
    seat: SeatId;
    slots: number[];
    handCount: number;
    faceUp?: { slot: number; card: CardInstanceId }[];
  };
  bonusDepth?: number;
  endTurn?: boolean | "ability";
}
export function outcome(A: HandSign, B: HandSign) {
  return A === B
    ? null
    : { rock: "scissors", paper: "rock", scissors: "paper" }[A] === B
      ? ("A" as const)
      : ("B" as const);
}
