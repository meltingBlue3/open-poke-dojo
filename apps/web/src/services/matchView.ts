import {
  describeProjectedEvent,
  describeProjectedEventSegments,
  type ProjectedLogSegment,
} from "../utils/events";
import { borrowedAttackSource, type SeatId } from "@open-poke-dojo/engine";
import type { Format } from "@open-poke-dojo/cards/client";
import type { Difficulty } from "@open-poke-dojo/simulator";
import type {
  BattleViewEnvelope,
  MatchMode,
  MatchResultSummary,
  PublicCardFaces,
} from "@open-poke-dojo/protocol";

export type { ProjectedLogSegment };

export interface BattleLogEntry {
  id: string;
  turn: number;
  seat: SeatId | "system";
  text: string;
  segments?: readonly ProjectedLogSegment[];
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
  faces: PublicCardFaces;
  isSpectator?: boolean;
  roomCode?: string | null;
}

function resolveAttackName(id: string, cards: PublicCardFaces): string {
  const borrowed = borrowedAttackSource(id);
  if (borrowed) {
    const name = cards[borrowed.print]?.attacksSummary.find((a) => a.id === borrowed.slot)?.name;
    if (name) return name;
  }
  for (const card of Object.values(cards)) {
    const found = card.attacksSummary.find((atk) => atk.id === id);
    if (found) return found.name;
  }
  return id;
}

export function formatProjectedEvent(
  ev: BattleViewEnvelope["recentEvents"][number],
  seatLabel: (seat: SeatId) => string,
  cards: PublicCardFaces,
) {
  return describeProjectedEvent(
    ev,
    seatLabel,
    (id) => cards[id]?.name ?? `卡牌 #${id}`,
    (id) => resolveAttackName(id, cards),
  );
}

export function formatProjectedEventSegments(
  ev: BattleViewEnvelope["recentEvents"][number],
  seatLabel: (seat: SeatId) => string,
  cards: PublicCardFaces,
): ProjectedLogSegment[] {
  return describeProjectedEventSegments(
    ev,
    seatLabel,
    (id) => cards[id]?.name ?? `卡牌 #${id}`,
    (id) => resolveAttackName(id, cards),
  );
}
