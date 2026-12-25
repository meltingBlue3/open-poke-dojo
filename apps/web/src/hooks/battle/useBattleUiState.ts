import { useCallback, useState } from "react";
import type { Action } from "@open-poke-dojo/engine";
import type {
  SelectedSubject,
  BoardInteractionMode,
  ZoneInspectorState,
} from "../../components/battle/logic/models";
import type { UseBattleInteractionParams } from "./interactionTypes";

export function useBattleUiState({
  askAttack: askAttackProp,
  onChangeAskAttack,
  aim: aimProp,
  onChangeAim,
}: UseBattleInteractionParams) {
  const [selected, setSelected] = useState<SelectedSubject>(null);
  const [mode, setMode] = useState<BoardInteractionMode>({ kind: "idle" });
  const [system, setSystem] = useState<"settings" | "concede" | null>(null);
  const [localAskAttack, setLocalAskAttack] = useState(() => askAttackProp ?? false);
  const [confirmAttack, setConfirmAttack] = useState<Action | null>(null);
  const [localAim, setLocalAim] = useState(() => aimProp ?? true);
  const [hoverPrint, setHoverPrint] = useState<number | null>(null);
  const [logFilter, setLogFilter] = useState("全部");
  const [floatingLogOpen, setFloatingLogOpen] = useState(false);
  const [peek, setPeek] = useState(false);

  const askAttack = onChangeAskAttack ? (askAttackProp ?? false) : localAskAttack;
  const aim = onChangeAim ? (aimProp ?? true) : localAim;

  const setAskAttack = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const value = typeof next === "function" ? next(askAttack) : next;
      if (onChangeAskAttack) {
        onChangeAskAttack(value);
      } else {
        setLocalAskAttack(value);
      }
    },
    [askAttack, onChangeAskAttack],
  );

  const setAim = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      const value = typeof next === "function" ? next(aim) : next;
      if (onChangeAim) {
        onChangeAim(value);
      } else {
        setLocalAim(value);
      }
    },
    [aim, onChangeAim],
  );
  const [peekSummary, setPeekSummary] = useState("选择中");
  const [sidebarTab, setSidebarTab] = useState<"detail" | "log">("detail");
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [zoneModal, setZoneModal] = useState<ZoneInspectorState | null>(null);
  const [costTrayCardRef, setCostTrayCardRef] = useState<string | null>(null);
  const [costTrayDiscards, setCostTrayDiscards] = useState<string[]>([]);
  const [attackAnim, setAttackAnim] = useState<"self" | "opp" | null>(null);
  return {
    state: {
      selected,
      setSelected,
      mode,
      setMode,
      system,
      setSystem,
      askAttack,
      setAskAttack,
      confirmAttack,
      setConfirmAttack,
      aim,
      setAim,
      hoverPrint,
      setHoverPrint,
      logFilter,
      setLogFilter,
      floatingLogOpen,
      setFloatingLogOpen,
      peek,
      setPeek,
      peekSummary,
      setPeekSummary,
      sidebarTab,
      setSidebarTab,
      mobileSheetOpen,
      setMobileSheetOpen,
      zoneModal,
      setZoneModal,
      costTrayCardRef,
      setCostTrayCardRef,
      costTrayDiscards,
      setCostTrayDiscards,
      attackAnim,
    },
    setAttackAnim,
  };
}

export type BattleUiState = ReturnType<typeof useBattleUiState>["state"];
