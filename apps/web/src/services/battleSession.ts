import { createContext, useContext } from "react";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import type { AvatarAttribute, CardPresentation, CardZoomCollection } from "@open-poke-dojo/ui";
import type { MatchSnapshot } from "./matchView";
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
  activeMatch:
    | (Pick<
        MatchSnapshot,
        | "activeSeat"
        | "mode"
        | "seatAName"
        | "seatBName"
        | "roomCode"
        | "isSpectator"
        | "ended"
        | "envelope"
        | "otherSeatPending"
        | "logs"
      > &
        Partial<Pick<MatchSnapshot, "deckAName" | "deckBName">>)
    | null;
  commandPending: boolean;
  matchError: string | null;
  pausedReason: string | null;
  soloAutoSwitch?: boolean | undefined;
  setSoloAutoSwitch?: ((value: boolean) => void) | undefined;
  battleAskAttack?: boolean | undefined;
  setBattleAskAttack?: ((value: boolean) => void) | undefined;
  battleAimLine?: boolean | undefined;
  setBattleAimLine?: ((value: boolean) => void) | undefined;
  battleSidebarCollapsed?: boolean | undefined;
  setBattleSidebarCollapsed?: ((value: boolean) => void) | undefined;
  zoomCard: CardPresentation | null;
  setZoomCard: (card: CardPresentation | null) => void;
  zoomCollection?: CardZoomCollection | null | undefined;
  setZoomCollection?: ((collection: CardZoomCollection | null) => void) | undefined;
  updateSettings: (settings: Partial<Preferences>) => void;
  setRoute: (route: "play" | "home") => void;
  setActiveSeat: (seat: SeatId) => void;
  dispatchBattleAction: (seat: SeatId, action: Action) => Promise<boolean>;
  dispatchBattleDecision: (seat: SeatId, decision: Decision) => Promise<boolean>;
  concedeMatch: () => void;
  exitSpectate: () => void;
}
export const BattleSessionContext = createContext<BattleSession | null>(null);
export function useBattleSession() {
  const session = useContext(BattleSessionContext);
  if (!session) throw Error("Missing battle session");
  return session;
}
