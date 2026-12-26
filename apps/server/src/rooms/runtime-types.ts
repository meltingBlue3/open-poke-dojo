import type { MatchRow } from "@open-poke-dojo/database";
import type { SeatId } from "@open-poke-dojo/engine";
import type * as P from "@open-poke-dojo/protocol";
import type { Clock, TimerConfig } from "./timers.js";
import type { PublicEvent } from "./summary.js";
export type Token = {
  matchId: string;
  seat: SeatId;
  observerVersion: number;
  commitVersion: number;
};
import type { EngineSession } from "./engine-session.js";
export type Room = EngineSession & {
  row: MatchRow;
  clock: Clock;
  events: PublicEvent[];
  tokens: Map<string, Token>;
  timer?: NodeJS.Timeout;
  aiPending: boolean;
  failures: number;
  published: Map<string, string>;

  summary: P.MatchResultSummary | null;
};
export interface Options {
  timerConfig?: TimerConfig;
  /** Server-owned randomness for repeatable integration tests. Never taken from a player request. */
  nextMatchSeed?: () => number;
  afterCommitHook?: () => unknown;
  beforeCommitHook?: () => unknown;
}
export interface Delivery {
  view: (row: MatchRow, seat: SeatId | null, v: P.BattleViewEnvelope) => void;
  end: (row: MatchRow, r: P.MatchResultSummary) => void;
  pause: (row: MatchRow) => void;
}
