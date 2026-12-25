import type { Trigger } from "../triggers/queue.js";
import type { ActiveModifier } from "../modifiers/index.js";
import type { Conditions } from "../conditions/index.js";
import type { SeatId, MatchRuleset, MatchContentBundle } from "../domain/content.js";
import type {
  CardInstanceId,
  InPlayEntityId,
  FormId,
  AttachmentId,
  CurrentRole,
  MatchVersionManifest,
} from "../domain/identity.js";
import type { RandomState, RandomSource } from "../random/index.js";
import type { RuleEvent } from "../events/facts.js";
export interface MatchConfig {
  matchId: string;
  rules: MatchRuleset;
  content: MatchContentBundle;
  decks: Record<SeatId, number[]>;
  random: RandomSource;
}
export interface CardInstance {
  id: CardInstanceId;
  owner: SeatId;
  printId: number;
}
export interface FormLayer {
  cards: CardInstanceId[];
  id: FormId;
  card: CardInstanceId;
  role: CurrentRole;
}
export interface AttachmentRecord {
  id: AttachmentId;
  host: InPlayEntityId;
  card: CardInstanceId;
  role: CurrentRole;
}
import type { ResolutionFrame, Protections } from "../resolution/frame.js";
export interface InPlayEntityRecord {
  protections?: Protections;
  id: InPlayEntityId;
  layers: FormLayer[];
  attachments: AttachmentRecord[];
  damageCounters: number;
  pendingKnockout?: true;
  formGeneration: number;
  enteredPlayTurn: number;
  lastEvolvedTurn: number | null;
  evolutionEligibleTurn: number;
  conditions: Conditions;
  /** Legacy fixture input. New conditions live in conditions. */
  statuses: ("sleep" | "paralysis" | "confusion" | "poison" | "burn")[];
}
export interface PrizeSlotRecord {
  faceUp?: true;
  slot: number;
  card: CardInstanceId | null;
}
export interface ResolutionStagingRecord {
  card: CardInstanceId;
  owner: SeatId;
  slot?: number;
  purpose: "in_use_trainer" | "prize_h_window" | "t1_draw_h_window";
  frameId: string | null;
  disposal: "discard" | "hand" | "lost_zone" | "play";
}
export interface PlayerState extends Usage {
  deck: CardInstanceId[];
  hand: CardInstanceId[];
  discard: CardInstanceId[];
  active: InPlayEntityRecord | null;
  bench: InPlayEntityRecord[];
  prizes: PrizeSlotRecord[];
  personalTurns: number;

  lostZone: CardInstanceId[];
  deckEpoch: number;

  mulliganBonusMax: number;
  epoch: number;
}
import type { Usage } from "../usage/index.js";
export type Action =
  | { kind: "attach_batch"; cards: string[]; target: number }
  | { kind: "embrace"; index: number; target: number }
  | { kind: "evolve"; card: string; target: number; candy?: string }
  | { kind: "tool" | "role"; card: string; target: number }
  | { kind: "stadium"; card: string }
  | { kind: "use_stadium" }
  | { kind: "ability"; target: number; slot: string; attachment?: number }
  | { kind: "assemble"; group: string; parts: number[] }
  | { kind: "discard_self"; target: number }
  | { kind: "recover_discard"; index: number }
  | { kind: "trainer"; cards: string[] }
  | { kind: "pass" }
  | { kind: "attack"; attack: string }
  | { kind: "play"; card: string }
  | { kind: "attach"; card: string; target: number }
  | { kind: "retreat"; bench: number; discard: number[] };
export type HandSign = "rock" | "paper" | "scissors";
export type Decision =
  | { kind: "rps"; sign: HandSign }
  | { kind: "resolve"; index: number }
  | { kind: "overflow"; indices: number[] }
  | { kind: "select_cards"; cards: string[] }
  | { kind: "select_target"; target: string }
  | { kind: "allocate_counters"; allocations: number[] }
  | { kind: "choose_option"; option: number }
  | { kind: "choose_order"; order: number[] }
  | { kind: "order"; choice: "first" | "second" }
  | { kind: "placement"; active: string; bench: string[] }
  | { kind: "bonus"; count: number }
  | { kind: "supplement"; bench: string[] }
  | { kind: "prize"; slot: number }
  | { kind: "prize"; slots: number[] }
  | { kind: "promote"; bench: number };
export type AdvanceInput = {
  commandId: string;
  expectedCommitVersion?: number;
  expectedPromptGeneration?: number;
} & (
  | {
      actorSeat: SeatId | "spectator";
      expectedCommitVersion: number;
      payload: { type: "action"; action: Action };
    }
  | {
      actorSeat: SeatId | "spectator";
      expectedPromptGeneration: number;
      payload: { type: "decision"; decision: Decision };
    }
  | { actorSeat: "system"; expectedCommitVersion: number; payload: { type: "auto_continue" } }
);
export interface PlayerPrompt {
  attackNames?: string[];
  reason?: string;
  targetSeat?: SeatId;
  maxPerTarget?: number;
  fixedPerTarget?: number;
  benchOptions?: string[];
  canDecline?: boolean;
  overflow?: { kind: "bench" } | { kind: "tools"; target: number };
  min?: number;
  exact?: number;
  allowZero?: boolean;
  uniqueEntities?: true;
  zone?: "hand" | "deck" | "discard" | "bench" | "field" | "prizes" | "attachment";
  requiredUnits?: number;
  /** Optional subset that must be represented in a choice, even when there is surplus. */
  requiredCardGroup?: { options: string[]; min: number };
  /** Chooser-only, public host slots per private card reference. */
  energyAllocation?: { mode: "same" | "distinct"; hosts: { ref: string; slots: number[] }[] };
  filterDesc?: string;
  targetBench?: number;
  candidates?: {
    searchRef: string;
    print: number;
    bucket?: string;
    bucketLimit?: number;
    owner?: SeatId;
    host?: number;
    units?: number;
  }[];
  total?: number;
  seat: SeatId;
  generation: number;
  kind: Decision["kind"];
  options: (string | number)[];
  max: number;
}
export interface PromptGroup {
  generation: number;
  opened: number;
  prompts: PlayerPrompt[];
  sealed: Partial<Record<SeatId, Decision>>;
}
export type NextResponsibility =
  | { type: "action"; seat: SeatId }
  | { type: "decision"; group: PromptGroup }
  | { type: "ended" }
  | { type: "auto_continue" };
export interface IdempotencyReceipt {
  seat: AdvanceInput["actorSeat"];
  commandId: string;
  intent: string;
  stateDigest: string;
  nextDigest: string;
  commitVersion: number;
  eventEnd: number;
  cursor: number;
}
export interface MatchResult {
  winner: SeatId | "draw";
  reason: "ordinary" | "deck_out";
}
export type Window =
  | "S0"
  | "S1"
  | "S2"
  | "S3"
  | "S4"
  | "S5"
  | "S6"
  | "T0"
  | "T1"
  | "M"
  | "A1"
  | "A2"
  | "A3"
  | "A4"
  | "A5"
  | "A6"
  | "A7"
  | "K"
  | "H"
  | "V"
  | "Z"
  | "C"
  | "ended";
import type { Progress } from "../resolution/progress.js";
export interface MatchState {
  nextConditionSeq: number;
  progress: Progress;
  stadium: { card: CardInstanceId; owner: SeatId; enteredAtCommit: number } | null;
  modifiers: ActiveModifier[];
  extraTurnQueue: SeatId[];
  pendingOverflows: { seat: SeatId; host?: InPlayEntityId; excess: number; options: number[] }[];
  overflowFirst: SeatId | null;
  triggers: Trigger[];
  config: MatchConfig;
  manifest: MatchVersionManifest;
  instances: Record<string, CardInstance>;
  players: Record<SeatId, PlayerState>;
  random: RandomState;
  window: Window;
  turn: number;
  current: SeatId;
  first: SeatId | null;
  next: NextResponsibility;
  generation: number;
  result: MatchResult | null;
  stack: ResolutionFrame[];
  attackDamaged: InPlayEntityId[];
  staging: ResolutionStagingRecord[];
  pendingPrizes: { seat: SeatId; knockoutId: number }[];
  choiceHolder: SeatId;
  observerVersions: Record<SeatId | "spectator" | "public_replay", number>;
  observerPromptSeq: Record<SeatId, number>;
  checkpointOrigin: "attack" | "checkup" | "effect" | "end_turn";
  events: RuleEvent[];
  commitVersion: number;
  inputs: AdvanceInput[];
  receipts: IdempotencyReceipt[];
}
export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x));
}
export function canonical(x: unknown): string {
  return JSON.stringify(x, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}
