import type {
  Action,
  CurrentRole,
  Decision,
  EnergyAttributeCode,
  HandSign,
  PlayerPrompt,
  SeatId,
  Window,
} from "@open-poke-dojo/engine";

export type MatchMode = "online_matchmaking" | "solo_mirror" | "ai_practice" | "friend_room";

export type ClientCommandEnvelope =
  | {
      matchId: string;
      commandId: string;
      actionToken: string;
      payload: { type: "action"; action: Action };
    }
  | {
      matchId: string;
      commandId: string;
      expectedPromptGeneration: number;
      payload: { type: "decision"; decision: Decision };
    };

export type BattleObserverRole =
  { role: "player"; seat: SeatId } | { role: "spectator" | "public_replay" };

export type ProjectedEvent =
  | { type: "returned"; seat: SeatId; print: string }
  | { type: "attack"; seat: SeatId; attack: string; print?: string }
  | { type: "attackCopied"; seat: SeatId; attack: string; print: string }
  | { type: "coinFlipped"; seat: SeatId; flips: boolean[]; print?: string }
  | { type: "damage"; seat: SeatId; target: "active"; D6: number }
  | { type: "damage"; seat: SeatId; target: "bench"; bench: number; D6: number }
  | {
      type: "cardsInspected" | "cardsRevealed" | "cardsDiscarded" | "cardsLost" | "trainerUsed";
      seat: SeatId;
      prints: string[];
    }
  | { type: "deckShuffled" | "switched" | "handDeckTopSwapped"; seat: SeatId }
  | { type: "trainerCheck"; seat: SeatId; passed: boolean }
  | {
      type: "effectBlocked" | "damageCountersPlaced" | "damageCountersMoved";
      seat: SeatId;
      count: number;
    };

export type ProjectedEntity =
  | { faceDown: true }
  | {
      print: string;
      hp: number;
      maxHp: number;
      retreatCost: number;
      usedAbilityNames?: string[];
      energyUnits: EnergyAttributeCode[][];
      attachmentEnergyUnits: number[];
      statuses: ("sleep" | "paralysis" | "confusion" | "poison" | "burn")[];
      conditions: {
        poison: number | null;
        burn: number | null;
        exclusive: "sleep" | "paralysis" | "confusion" | null;
      };
      cannotAttack: boolean;
      cannotRetreat: boolean;
      weaknessRemoved: boolean;
      weaknessOverride: { attribute: EnergyAttributeCode; factor: number } | null;
      roles: CurrentRole[];
      forms: string[][];
      attachments: string[];
    };

export interface ProjectedPlayer {
  deck: number;
  handCount: number;
  hand: { ref: string; print: string }[] | null;
  active: ProjectedEntity | null;
  bench: ProjectedEntity[];
  prizes: boolean[];
  faceUpPrizes: (string | null)[];
  discard: string[];
  lostZone: string[];
  attached: boolean;
  retreated: boolean;
  supporterUsed: boolean;
  vstarUsed: boolean;
  gxUsed: boolean;
  stadiumPlayed: boolean;
  stadiumUsed: boolean;
  locks: { items: boolean; tools: boolean };
  personalTurns: number;
}

export interface PromptMeta {
  prizeAction?: "reveal" | "discard" | "swap_deck_top";
  sourcePrint?: string;
  orderSources?: { print: string; slot: number; abilityIndex: number | null }[];
  energyPrint?: string;
  targetSeat?: SeatId;
  reason?: string;
  transferFrom?: number;
  transferTo?: number;
}

export interface ObserverView {
  role: "player" | "spectator" | "public_replay";
  stadium: { print: string; owner: SeatId; toolsSuppressed: boolean } | null;
  choiceHolder: SeatId;
  firstPlayer: SeatId | null;
  first: SeatId | null;
  turn: number;
  current: SeatId | null;
  window: Window;
  result: { winner: SeatId | "draw"; reason: "ordinary" | "deck_out" } | null;
  players: { A: ProjectedPlayer; B: ProjectedPlayer };
  prompt: PlayerPrompt | null;
  promptMeta: PromptMeta | null;
  viewing: string[] | null;
  provisionalCoins: boolean[] | null;
  signs: { round: number; A: HandSign; B: HandSign; winner: SeatId | null }[];
  waiting: boolean;
  staging: { seat: SeatId; print: string }[];
  events: ProjectedEvent[];
  eventTurns: number[];
  actions: Action[];
  observerVersion: number;
  mulligans: { type: "mulligan"; seat: SeatId; prints: string[]; mutual: boolean }[];
}

export interface BattleViewEnvelope {
  matchId: string;
  mode: MatchMode;
  format: string;
  observerRole: BattleObserverRole;
  actionToken?: string | undefined;
  observerVersion: number;
  view: ObserverView;
  legalActions: Action[];
  prompt: PlayerPrompt | null;
  recentEvents: ProjectedEvent[];
  timers?: { A: number; B: number } | undefined;
}

export interface BattleAck {
  matchId: string;
  commandId: string;
  status:
    | "accepted"
    | "idempotent_replay"
    | "rejected"
    | "stale"
    | "command_id_conflict"
    | "unresolved_ruling";
  actionToken?: string | undefined;
}

export interface ReplayTurnSummary {
  turn: number;
  seat: SeatId;
  events: ProjectedEvent[];
}

export type ResultReason =
  | "prizes"
  | "empty_board"
  | "both_conditions"
  | "simultaneous"
  | "concede"
  | "timeout"
  | "deck_out"
  | "ordinary";
export interface MatchResultSummary {
  reason?: ResultReason | undefined;
  matchId: string;
  winner: SeatId | "draw";
  prizeScore: { A: number; B: number };
  stats: { totalDamage: number; knockouts: number; supportersPlayed: number; evolutions: number };
  keyCardPrintIds: string[];
  timeline: ReplayTurnSummary[];
}
