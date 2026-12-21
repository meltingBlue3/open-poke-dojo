import { describeProjectedEvent } from "../utils/events";
import type { SeatId } from "@open-poke-dojo/engine";
import type { Format } from "@open-poke-dojo/cards/client";
import type { Difficulty } from "@open-poke-dojo/simulator";
import type {
  BattleViewEnvelope,
  MatchMode,
  MatchResultSummary,
  PublicCatalog,
} from "@open-poke-dojo/protocol";
import { CARD_CATALOG } from "./catalog";
export interface BattleLogEntry {
  id: string;
  turn: number;
  seat: SeatId | "system";
  text: string;
}

export type ClientMatchResultSummary = MatchResultSummary;
export interface MatchSnapshot {
  matchId: string;
  mode: MatchMode;
  format: Format;
  deckAName: string;
  deckBName: string;
  seatAName: string;
  seatBName: string;
  aiDifficulty: Difficulty;
  activeSeat: SeatId;
  envelope: BattleViewEnvelope;
  /** In solo_mirror, indicates if the opposite seat currently holds a prompt or turn. */
  otherSeatPending: boolean;
  logs: BattleLogEntry[];
  ended: boolean;
  concededBy: SeatId | null;
  faces?: PublicCatalog["cards"];
  isRemote?: boolean;
  isSpectator?: boolean;
  roomCode?: string | null;
}

export function formatProjectedEvent(
  ev: BattleViewEnvelope["recentEvents"][number],
  seatLabel: (seat: SeatId) => string,
  cards = CARD_CATALOG,
) {
  return describeProjectedEvent(ev, seatLabel, (id) => cards[id]?.name ?? `卡牌 #${id}`);
}
