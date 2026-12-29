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
  | { type: "returned"; seat: SeatId; print: number }
  | { type: "attack"; seat: SeatId; attack: string; print?: number }
  | { type: "attackCopied"; seat: SeatId; attack: string; print: number }
  | { type: "coinFlipped"; seat: SeatId; flips: boolean[]; print?: number }
  | { type: "damage"; seat: SeatId; target: "active"; D6: number }
  | { type: "damage"; seat: SeatId; target: "bench"; bench: number; D6: number }
  | {
      type: "cardsInspected" | "cardsRevealed" | "cardsDiscarded" | "cardsLost" | "trainerUsed";
      seat: SeatId;
      prints: number[];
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
      print: number;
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
      forms: number[][];
      attachments: number[];
    };

export interface ProjectedPlayer {
  deck: number;
  handCount: number;
  hand: { ref: string; print: number }[] | null;
  active: ProjectedEntity | null;
  bench: ProjectedEntity[];
  prizes: boolean[];
  faceUpPrizes: (number | null)[];
  discard: number[];
  lostZone: number[];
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
  sourcePrint?: number;
  orderSources?: { print: number; slot: number; abilityIndex: number | null }[];
  energyPrint?: number;
  targetSeat?: SeatId;
  reason?: string;
  transferFrom?: number;
  transferTo?: number;
}

export interface ObserverView {
  role: "player" | "spectator" | "public_replay";
  stadium: { print: number; owner: SeatId; toolsSuppressed: boolean } | null;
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
  viewing: number[] | null;
  provisionalCoins: boolean[] | null;
  signs: { round: number; A: HandSign; B: HandSign; winner: SeatId | null }[];
  waiting: boolean;
  staging: { seat: SeatId; print: number }[];
  events: ProjectedEvent[];
  eventTurns: number[];
  actions: Action[];
  observerVersion: number;
  mulligans: { type: "mulligan"; seat: SeatId; prints: number[]; mutual: boolean }[];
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

export interface MatchResultSummary {
  matchId: string;
  winner: SeatId | "draw";
  prizeScore: { A: number; B: number };
  stats: { totalDamage: number; knockouts: number; supportersPlayed: number; evolutions: number };
  keyCardPrintIds: number[];
  timeline: ReplayTurnSummary[];
}
