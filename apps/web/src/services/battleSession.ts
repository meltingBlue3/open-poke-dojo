import { createContext, useContext } from "react";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import type { AvatarAttribute, CardPresentation } from "@open-poke-dojo/ui";
import type { LocalMatchSnapshot } from "../engine/localMatch";
import type { BattleCatalog } from "../utils/battleHud";

type Preferences = {
  animationSpeed: "standard" | "fast";
  hoverPreview: boolean;
  dragSensitivity: number;
};
export interface BattleSession {
  catalog: BattleCatalog;
  account: {
    avatar: AvatarAttribute;
    cosmetics: { coinId: string; cardBackId: string; playmatId: string };
    settings: Preferences;
  };
  activeMatch: Pick<
    LocalMatchSnapshot,
    | "activeSeat"
    | "mode"
    | "seatAName"
    | "seatBName"
    | "roomCode"
    | "isSpectator"
    | "isRemote"
    | "ended"
    | "envelope"
    | "otherSeatPending"
    | "logs"
    | "aiError"
  > | null;
  matchError: string | null;
  pausedReason: string | null;
  zoomCard: CardPresentation | null;
  setZoomCard: (card: CardPresentation | null) => void;
  updateSettings: (settings: Partial<Preferences>) => void;
  setRoute: (route: "play" | "home") => void;
  setActiveSeat: (seat: SeatId) => void;
  dispatchBattleAction: (seat: SeatId, action: Action) => Promise<boolean>;
  dispatchBattleDecision: (seat: SeatId, decision: Decision) => Promise<boolean>;
  concedeMatch: () => void;
  exitSpectate: () => void;
  stepAiTurn?: () => Promise<boolean>;
  retryAiTurn?: () => void;
}
export const BattleSessionContext = createContext<BattleSession | null>(null);
export function useBattleSession() {
  const session = useContext(BattleSessionContext);
  if (!session) throw Error("Missing battle session");
  return session;
}
