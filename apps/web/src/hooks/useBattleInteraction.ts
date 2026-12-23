import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { CardPresentation, CardZoomCollection } from "@open-poke-dojo/ui";
import type { AllocationSlotControl } from "../components/battle/BattleFieldCard";
import {
  analyzeRetreatState,
  asLiveEntity,
  benchIndexFromSearchRef,
  buildAllocateTargetMap,
  canPeekBoard,
  countDiscardBasicPsychic,
  getAbilityReadySlots,
  getCandyEvolveActions,
  getPlayableHandRefs,
  getValidFieldTargetsForHand,
  isBoardDirectPrompt,
  resolvePromptTarget,
  shouldExitEmbraceMode,
  slotHasContextActions,
  type BattlePlayerView,
  type BoardInteractionMode,
  type SelectedSubject,
} from "../components/battle/battleTypes";
import type { BattleCatalog } from "../utils/battleHud";
import { useBattleGesture } from "./useBattleGesture";

export interface UseBattleInteractionParams {
  env: BattleViewEnvelope | null;
  seat: SeatId;
  isPortraitBoard: boolean;
  isTouchInput: boolean;
  useSheetInspector: boolean;
  isSpectator: boolean;
  isPaused: boolean;
  commandPending: boolean;
  dragSensitivity: number;
  catalog: BattleCatalog;
  zoomCard: CardPresentation | null;
  zoomCollection?: CardZoomCollection | null | undefined;
  askAttack?: boolean | undefined;
  onChangeAskAttack?: ((value: boolean) => void) | undefined;
  aim?: boolean | undefined;
  onChangeAim?: ((value: boolean) => void) | undefined;
  onInspectFieldEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => void)
    | undefined;
  dispatchBattleAction: (seat: SeatId, action: Action) => Promise<boolean>;
  dispatchBattleDecision: (seat: SeatId, decision: Decision) => Promise<boolean>;
}

export function useBattleInteraction({
  env,
  seat,
  isPortraitBoard,
  isTouchInput,
  useSheetInspector,
  isSpectator,
  isPaused,
  commandPending,
  dragSensitivity,
  catalog,
  zoomCard,
  zoomCollection = null,
  askAttack: askAttackProp,
  onChangeAskAttack,
  aim: aimProp,
  onChangeAim,
  onInspectFieldEntity,
  dispatchBattleAction,
  dispatchBattleDecision,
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
  const [zoneModal, setZoneModal] = useState<{ title: string; prints: number[] } | null>(null);
  const [costTrayCardRef, setCostTrayCardRef] = useState<string | null>(null);
  const [costTrayDiscards, setCostTrayDiscards] = useState<string[]>([]);
  const [attackAnim, setAttackAnim] = useState<"self" | "opp" | null>(null);

  // Board-direct mandatory prompt local working states
  const [allocations, setAllocations] = useState<number[]>([]);
  const [evolveBenchSelected, setEvolveBenchSelected] = useState<string[]>([]);
  const [overflowBenchSelected, setOverflowBenchSelected] = useState<number[]>([]);
  const [transferSourceSlot, setTransferSourceSlot] = useState<number | null>(null);
  const [transferTargetSlot, setTransferTargetSlot] = useState<number | null>(null);
  const [transferHoverSlot, setTransferHoverSlot] = useState<number | null>(null);

  const controlsLocked = isSpectator || isPaused || commandPending;
  const obsVersion = env?.observerVersion ?? -1;

  const legalActions = useMemo(
    () => (controlsLocked ? [] : (env?.legalActions ?? [])),
    [env?.legalActions, controlsLocked],
  );
  const rawPrompt = !controlsLocked ? (env?.prompt ?? null) : null;
  const activeBoardPrompt =
    rawPrompt && rawPrompt.seat === seat && isBoardDirectPrompt(rawPrompt) ? rawPrompt : null;

  const embraceActions = useMemo(
    () =>
      legalActions.filter((a): a is Extract<Action, { kind: "embrace" }> => a.kind === "embrace"),
    [legalActions],
  );
  const retreatActions = useMemo(
    () =>
      legalActions.filter((a): a is Extract<Action, { kind: "retreat" }> => a.kind === "retreat"),
    [legalActions],
  );
  const candyEvolveActions = useMemo(() => getCandyEvolveActions(legalActions), [legalActions]);
  const playableHandRefs = useMemo(() => getPlayableHandRefs(legalActions), [legalActions]);

  // Reset UI state on seat change; preserve continuous Embrace mode across obsVersion bumps
  useEffect(() => {
    setSelected(null);
    setMode({ kind: "idle" });
    setHoverPrint(null);
    setMobileSheetOpen(false);
    setPeek(false);
    setConfirmAttack(null);
    setSystem(null);
    setCostTrayCardRef(null);
    setCostTrayDiscards([]);
  }, [seat]);

  useEffect(() => {
    setSelected(null);
    setHoverPrint(null);
    setMobileSheetOpen(false);
    setPeek(false);
    setConfirmAttack(null);
    setSystem(null);
    setCostTrayCardRef(null);
    setCostTrayDiscards([]);
    setMode((prev) => (prev.kind === "embrace" ? prev : { kind: "idle" }));
  }, [obsVersion]);

  // Automatically exit Embrace mode once no embrace actions remain or prompt shifts (never while commandPending)
  useEffect(() => {
    if (shouldExitEmbraceMode(mode, commandPending, embraceActions.length, Boolean(rawPrompt))) {
      setMode({ kind: "idle" });
    }
  }, [mode, commandPending, embraceActions.length, rawPrompt]);

  const promptMeta = env?.view.promptMeta ?? null;

  // Synchronize board-direct prompt working states when prompt generation changes
  useEffect(() => {
    setTransferHoverSlot(null);
    if (activeBoardPrompt?.kind === "allocate_counters") {
      setAllocations(activeBoardPrompt.options.map(() => 0));
    } else {
      setAllocations([]);
    }
    setEvolveBenchSelected([]);
    setOverflowBenchSelected([]);
    if (!activeBoardPrompt || activeBoardPrompt.reason === "counter_source") {
      setTransferSourceSlot(null);
      setTransferTargetSlot(null);
    } else if (activeBoardPrompt.reason === "counter_target") {
      if (promptMeta?.transferFrom !== undefined) {
        setTransferSourceSlot(promptMeta.transferFrom);
      }
      setTransferTargetSlot(null);
    } else if (activeBoardPrompt.reason === "counter_count") {
      if (promptMeta?.transferFrom !== undefined) {
        setTransferSourceSlot(promptMeta.transferFrom);
      }
      if (promptMeta?.transferTo !== undefined) {
        setTransferTargetSlot(promptMeta.transferTo);
      }
    }
  }, [
    activeBoardPrompt?.generation,
    activeBoardPrompt?.kind,
    activeBoardPrompt?.reason,
    activeBoardPrompt?.options,
    promptMeta?.transferFrom,
    promptMeta?.transferTo,
  ]);

  const gesture = useBattleGesture(
    isTouchInput,
    obsVersion,
    seat,
    dragSensitivity,
    playableHandRefs,
    onInspectFieldEntity,
    isPortraitBoard,
  );
  const { drag } = gesture;
  const zoomOpen = Boolean(zoomCard || zoomCollection);

  // Escape closes dismissible inspector / sub-modes / popovers (never mandatory engine prompts)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || zoomOpen) return;
      gesture.cancel();
      if (zoneModal) {
        setZoneModal(null);
        return;
      }
      if (system) {
        setSystem(null);
        return;
      }
      if (confirmAttack) {
        setConfirmAttack(null);
        return;
      }
      if (floatingLogOpen) {
        setFloatingLogOpen(false);
        return;
      }
      if (peek) {
        setPeek(false);
        return;
      }
      if (costTrayCardRef) {
        setCostTrayCardRef(null);
        setCostTrayDiscards([]);
      } else if (mode.kind !== "idle") {
        setMode({ kind: "idle" });
        setSelected(null);
      } else if (mobileSheetOpen) {
        setMobileSheetOpen(false);
      } else {
        setSelected(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    zoomOpen,
    zoneModal,
    system,
    confirmAttack,
    floatingLogOpen,
    peek,
    costTrayCardRef,
    mode.kind,
    mobileSheetOpen,
    gesture,
  ]);

  const canPeek = canPeekBoard(rawPrompt, activeBoardPrompt, controlsLocked);

  useEffect(() => {
    if (!canPeek) return;
    const toggle = (event: KeyboardEvent) => {
      if (
        event.key === "Tab" &&
        !event.altKey &&
        !event.ctrlKey &&
        !zoomOpen &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        setPeek((prev) => !prev);
      }
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [canPeek, zoomOpen]);

  const activeHandRef = drag?.ref ?? (selected?.kind === "hand" ? selected.ref : null);
  const validFieldTargets = useMemo(
    () => getValidFieldTargetsForHand(activeHandRef, legalActions),
    [activeHandRef, legalActions],
  );

  const dragCandyTargets = useMemo(() => {
    const slots = new Set<number>();
    if (!drag) return slots;
    for (const act of candyEvolveActions) {
      if (act.candy === drag.ref) slots.add(act.target);
    }
    return slots;
  }, [drag, candyEvolveActions]);

  const directHandAction = useMemo(() => {
    if (!activeHandRef) return null;
    return (
      legalActions.find(
        (a) =>
          (a.kind === "play" && a.card === activeHandRef) ||
          (a.kind === "stadium" && a.card === activeHandRef) ||
          (a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === activeHandRef),
      ) ?? null
    );
  }, [activeHandRef, legalActions]);

  const multiCardTrainerActions = useMemo(() => {
    if (!activeHandRef) return [];
    return legalActions.filter(
      (a): a is Extract<Action, { kind: "trainer" }> =>
        a.kind === "trainer" && a.cards.length > 1 && a.cards[0] === activeHandRef,
    );
  }, [activeHandRef, legalActions]);

  const selfPlayer: BattlePlayerView | null = env ? env.view.players[seat] : null;
  const selfActiveEntity = selfPlayer ? asLiveEntity(selfPlayer.active) : null;

  const abilityReadySlots = selfPlayer
    ? getAbilityReadySlots(legalActions, selfPlayer, catalog)
    : new Set<number>();
  const discardPsychicCount = selfPlayer ? countDiscardBasicPsychic(selfPlayer, catalog) : 0;
  const visualEmbraceActions =
    !isSpectator && !isPaused
      ? (env?.legalActions ?? []).filter(
          (a): a is Extract<Action, { kind: "embrace" }> => a.kind === "embrace",
        )
      : [];
  const embraceTargetSlots = new Set(
    (commandPending ? visualEmbraceActions : embraceActions).map((a) => a.target),
  );

  const retreatAnalysis = analyzeRetreatState(
    retreatActions,
    selfActiveEntity,
    mode.kind === "retreat" ? mode.selectedDiscard : [],
  );

  const candyBasicTargets = new Set<number>();
  const candyStage2HandRefs = new Set<string>();
  if (mode.kind === "candy") {
    for (const act of candyEvolveActions) {
      if (act.candy !== mode.candyRef) continue;
      if (mode.stage2Ref === null || act.card === mode.stage2Ref) {
        candyBasicTargets.add(act.target);
      }
      if (mode.targetSlot === null || act.target === mode.targetSlot) {
        candyStage2HandRefs.add(act.card);
      }
    }
  }

  const selectTargetMap = new Map<string, string>();
  if (env && activeBoardPrompt?.kind === "select_target") {
    for (const opt of activeBoardPrompt.options) {
      const targetRef = String(opt);
      const resolved = resolvePromptTarget(catalog, targetRef, seat, env, false);
      if (resolved) {
        selectTargetMap.set(`${resolved.owner}:${resolved.slot}`, targetRef);
      }
    }
  }

  const promoteBenchSlots = new Set<number>();
  if (activeBoardPrompt?.kind === "promote") {
    for (const opt of activeBoardPrompt.options) {
      promoteBenchSlots.add(Number(opt) + 1);
    }
  }

  const evolveBenchSlotToRef = new Map<number, string>();
  if (activeBoardPrompt?.kind === "select_cards" && activeBoardPrompt.zone === "bench") {
    for (const opt of activeBoardPrompt.options) {
      const refStr = String(opt);
      const benchIdx = benchIndexFromSearchRef(refStr);
      if (benchIdx !== null) evolveBenchSlotToRef.set(benchIdx + 1, refStr);
    }
  }

  const overflowBenchSlots = new Set<number>();
  if (activeBoardPrompt?.kind === "overflow" && activeBoardPrompt.overflow?.kind === "bench") {
    for (const opt of activeBoardPrompt.options) {
      overflowBenchSlots.add(Number(opt) + 1);
    }
  }

  const allocateSlotToOptionIdx = env
    ? buildAllocateTargetMap(activeBoardPrompt, catalog, seat, env)
    : new Map<string, number>();

  const fireAction = (action: Action) => {
    setMobileSheetOpen(false);
    if (action.kind !== "embrace") {
      setMode({ kind: "idle" });
    }
    if (action.kind === "attack") {
      setAttackAnim("self");
      window.setTimeout(() => setAttackAnim(null), 420);
    }
    void dispatchBattleAction(seat, action);
  };

  const submitDecision = (decision: Decision) => {
    void dispatchBattleDecision(seat, decision);
  };

  const handleStartRetreat = () => {
    if (retreatActions.length === 0) return;
    const init = analyzeRetreatState(retreatActions, selfActiveEntity, []);
    setSelected(null);
    if (init.isFree) {
      setMode({ kind: "retreat", selectedDiscard: [] });
    } else if (init.singleDiscardPreset) {
      setMode({ kind: "retreat", selectedDiscard: init.singleDiscardPreset });
    } else {
      setMode({ kind: "retreat", selectedDiscard: [] });
    }
  };

  const handleToggleRetreatDiscard = (attIdx: number) => {
    setMode((prev) => {
      if (prev.kind !== "retreat") return prev;
      const next = prev.selectedDiscard.includes(attIdx)
        ? prev.selectedDiscard.filter((x) => x !== attIdx)
        : [...prev.selectedDiscard, attIdx];
      return { kind: "retreat", selectedDiscard: next };
    });
  };

  const handleSelectHandCard = (ref: string, printId: number) => {
    if (activeBoardPrompt) return;

    if (mode.kind === "candy") {
      if (ref === mode.candyRef) {
        setMode({ kind: "idle" });
        setSelected(null);
        return;
      }
      if (candyStage2HandRefs.has(ref)) {
        if (mode.targetSlot !== null) {
          const match = candyEvolveActions.find(
            (a) => a.candy === mode.candyRef && a.target === mode.targetSlot && a.card === ref,
          );
          if (match) {
            fireAction(match);
            return;
          }
        } else {
          setMode({
            kind: "candy",
            candyRef: mode.candyRef,
            targetSlot: null,
            stage2Ref: ref,
          });
          setSelected({ kind: "hand", ref, printId });
          return;
        }
      }
    }

    if (candyEvolveActions.some((a) => a.candy === ref)) {
      setCostTrayCardRef(null);
      setSelected({ kind: "hand", ref, printId });
      setMode({ kind: "candy", candyRef: ref, targetSlot: null, stage2Ref: null });
      return;
    }

    const multiCost = legalActions.filter(
      (a) => a.kind === "trainer" && a.cards.length > 1 && a.cards[0] === ref,
    );
    if (multiCost.length > 0) {
      setMode({ kind: "idle" });
      setSelected({ kind: "hand", ref, printId });
      setCostTrayCardRef(ref);
      setCostTrayDiscards([]);
      return;
    }

    setCostTrayCardRef(null);
    setMode({ kind: "idle" });
    setSelected({ kind: "hand", ref, printId });
    const targets = getValidFieldTargetsForHand(ref, legalActions);
    if (useSheetInspector && targets.size === 0) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
  };

  const handleSelfFieldClick = (slot: number, printId: number) => {
    if (!selfPlayer) return;
    if (activeBoardPrompt) {
      if (activeBoardPrompt.kind === "promote" && promoteBenchSlots.has(slot)) {
        submitDecision({ kind: "promote", bench: slot - 1 });
        return;
      }
      if (activeBoardPrompt.kind === "select_target") {
        const targetRef = selectTargetMap.get(`self:${slot}`);
        if (targetRef) {
          if (activeBoardPrompt.reason === "counter_source") {
            setTransferSourceSlot(slot);
          }
          submitDecision({ kind: "select_target", target: targetRef });
        }
        return;
      }
      if (activeBoardPrompt.kind === "select_cards" && activeBoardPrompt.zone === "bench") {
        const searchRef = evolveBenchSlotToRef.get(slot);
        if (searchRef) {
          const maxAllowed = activeBoardPrompt.exact ?? activeBoardPrompt.max;
          setEvolveBenchSelected((prev) =>
            prev.includes(searchRef)
              ? prev.filter((x) => x !== searchRef)
              : prev.length < maxAllowed
                ? [...prev, searchRef]
                : prev,
          );
        }
        return;
      }
      if (activeBoardPrompt.kind === "allocate_counters") {
        return;
      }
      if (
        activeBoardPrompt.kind === "overflow" &&
        activeBoardPrompt.overflow?.kind === "bench" &&
        slot > 0 &&
        overflowBenchSlots.has(slot)
      ) {
        const benchIdx = slot - 1;
        const exact = activeBoardPrompt.exact ?? activeBoardPrompt.max ?? 1;
        setOverflowBenchSelected((prev) =>
          prev.includes(benchIdx)
            ? prev.filter((x) => x !== benchIdx)
            : prev.length < exact
              ? [...prev, benchIdx]
              : prev,
        );
        return;
      }
      setSelected({ kind: "field", owner: "self", slot, printId });
      return;
    }

    if (mode.kind === "retreat") {
      if (slot > 0 && retreatAnalysis.matchedDiscard !== null) {
        const act = retreatAnalysis.findActionForBenchSlot(slot);
        if (act) fireAction(act);
      }
      return;
    }

    if (mode.kind === "embrace") {
      if (controlsLocked) return;
      const act = embraceActions.find((a) => a.target === slot);
      if (act) fireAction(act);
      return;
    }

    if (mode.kind === "candy") {
      if (candyBasicTargets.has(slot)) {
        if (mode.stage2Ref) {
          const act = candyEvolveActions.find(
            (a) => a.candy === mode.candyRef && a.target === slot && a.card === mode.stage2Ref,
          );
          if (act) {
            fireAction(act);
            return;
          }
        }
        setMode({
          kind: "candy",
          candyRef: mode.candyRef,
          targetSlot: slot,
          stage2Ref: null,
        });
      }
      return;
    }

    if (selected?.kind === "hand") {
      const actions = validFieldTargets.get(slot);
      if (actions && actions.length > 0) {
        if (actions.length === 1) {
          fireAction(actions[0]!);
        } else {
          setMode({
            kind: "hand_multi_action",
            cardRef: selected.ref,
            targetSlot: slot,
            actions,
          });
        }
        return;
      }
    }

    setSelected({ kind: "field", owner: "self", slot, printId });
    if (slotHasContextActions(slot, isSpectator, selfPlayer, legalActions, catalog)) {
      setMode((prev) =>
        prev.kind === "context" && prev.slot === slot
          ? { kind: "idle" }
          : { kind: "context", slot },
      );
    } else {
      setMode({ kind: "idle" });
      if (useSheetInspector) {
        setSidebarTab("detail");
        setMobileSheetOpen(true);
      }
    }
  };

  const handleOppFieldClick = (slot: number, printId: number) => {
    if (activeBoardPrompt?.kind === "select_target") {
      const targetRef = selectTargetMap.get(`opp:${slot}`);
      if (targetRef) {
        if (activeBoardPrompt.reason === "counter_target") {
          setTransferTargetSlot(slot);
        }
        submitDecision({ kind: "select_target", target: targetRef });
      }
      return;
    }
    if (activeBoardPrompt?.kind === "allocate_counters") {
      return;
    }
    setMode({ kind: "idle" });
    setSelected({ kind: "field", owner: "opp", slot, printId });
    if (useSheetInspector) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
  };

  const handlePointerUpDrop = (event: ReactPointerEvent<HTMLDivElement>) => {
    const activeDrag = gesture.resolveDrop(event.clientX, event.clientY) ?? drag;
    if (!activeDrag || !gesture.hasPointer() || !event.isPrimary || event.button !== 0) return;
    gesture.cancel();
    if (activeDrag.blocked || controlsLocked || activeBoardPrompt) return;
    const slotEl = document
      .elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>("[data-field-slot]");
    const slotNum = slotEl ? Number(slotEl.dataset.fieldSlot) : null;

    const dropTargets = getValidFieldTargetsForHand(activeDrag.ref, legalActions);
    const dropCandyTargets = new Set<number>();
    for (const act of candyEvolveActions) {
      if (act.candy === activeDrag.ref) dropCandyTargets.add(act.target);
    }
    const dropDirectAction =
      legalActions.find(
        (a) =>
          (a.kind === "play" && a.card === activeDrag.ref) ||
          (a.kind === "stadium" && a.card === activeDrag.ref) ||
          (a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === activeDrag.ref),
      ) ?? null;

    if (slotNum !== null && dropCandyTargets.has(slotNum)) {
      setSelected({ kind: "hand", ref: activeDrag.ref, printId: activeDrag.print });
      setMode({
        kind: "candy",
        candyRef: activeDrag.ref,
        targetSlot: slotNum,
        stage2Ref: null,
      });
      return;
    }

    const slotActions = slotNum !== null ? dropTargets.get(slotNum) : undefined;
    if (slotActions && slotActions.length > 0) {
      if (slotActions.length === 1) {
        fireAction(slotActions[0]!);
      } else {
        setMode({
          kind: "hand_multi_action",
          cardRef: activeDrag.ref,
          targetSlot: slotNum!,
          actions: slotActions,
        });
      }
      return;
    }

    if (activeDrag.ready) {
      if (dropDirectAction) {
        fireAction(dropDirectAction);
      } else if (slotNum === null && dropTargets.size === 1) {
        const [onlySlot, onlyActions] = Array.from(dropTargets.entries())[0]!;
        if (
          onlyActions.length === 1 &&
          (onlyActions[0]!.kind === "attach" ||
            onlyActions[0]!.kind === "evolve" ||
            onlyActions[0]!.kind === "tool")
        ) {
          fireAction(onlyActions[0]!);
        } else if (onlyActions.length > 1) {
          setMode({
            kind: "hand_multi_action",
            cardRef: activeDrag.ref,
            targetSlot: onlySlot,
            actions: onlyActions,
          });
        } else {
          handleSelectHandCard(activeDrag.ref, activeDrag.print);
        }
      } else {
        handleSelectHandCard(activeDrag.ref, activeDrag.print);
      }
    }
  };

  const getAllocationControl = (
    key: `${"self" | "opp"}:${number}`,
  ): AllocationSlotControl | null => {
    if (activeBoardPrompt?.kind !== "allocate_counters") return null;
    const allocOptIdx = allocateSlotToOptionIdx.get(key);
    if (allocOptIdx === undefined) return null;
    const total = activeBoardPrompt.total ?? 1;
    const used = allocations.reduce((a, b) => a + b, 0);
    const count = allocations[allocOptIdx] ?? 0;
    const maxPer = activeBoardPrompt.maxPerTarget ?? total;
    const increment = activeBoardPrompt.fixedPerTarget ?? 1;
    return {
      count,
      canInc: used + increment <= total && count + increment <= maxPer,
      canDec: count > 0,
      onInc: () =>
        setAllocations((prev) =>
          prev.map((v, i) =>
            i === allocOptIdx && used + increment <= total && v + increment <= maxPer
              ? v + increment
              : v,
          ),
        ),
      onDec: () =>
        setAllocations((prev) =>
          prev.map((v, i) => (i === allocOptIdx ? Math.max(0, v - increment) : v)),
        ),
    };
  };

  const getSelfSlotProps = (slot: number) => {
    const isPromoteTarget = activeBoardPrompt?.kind === "promote" && promoteBenchSlots.has(slot);
    const isSelectTarget =
      activeBoardPrompt?.kind === "select_target" && selectTargetMap.has(`self:${slot}`);
    const evolveRef = evolveBenchSlotToRef.get(slot);
    const evolveOrderIdx = evolveRef ? evolveBenchSelected.indexOf(evolveRef) : -1;
    const isEvolveBenchTarget = Boolean(evolveRef);
    const isOverflowBenchTarget =
      activeBoardPrompt?.kind === "overflow" &&
      activeBoardPrompt.overflow?.kind === "bench" &&
      overflowBenchSlots.has(slot);
    const overflowOrderIdx = slot > 0 ? overflowBenchSelected.indexOf(slot - 1) : -1;
    const allocation = getAllocationControl(`self:${slot}`);
    const isAllocTarget = allocation !== null;
    const isRetreatBenchTarget =
      mode.kind === "retreat" && retreatAnalysis.legalBenchSlots.has(slot);
    const isEmbraceTarget = mode.kind === "embrace" && embraceTargetSlots.has(slot);
    const isCandyTarget =
      (mode.kind === "candy" && candyBasicTargets.has(slot)) || dragCandyTargets.has(slot);
    const handTargetActions =
      !activeBoardPrompt && mode.kind === "idle" ? validFieldTargets.get(slot) : undefined;
    const isHandTarget = Boolean(handTargetActions && handTargetActions.length > 0);

    const validTarget =
      isPromoteTarget ||
      isSelectTarget ||
      isEvolveBenchTarget ||
      isOverflowBenchTarget ||
      isAllocTarget ||
      isRetreatBenchTarget ||
      isEmbraceTarget ||
      isCandyTarget ||
      isHandTarget;

    const isTransferSource =
      activeBoardPrompt &&
      (activeBoardPrompt.reason === "counter_target" ||
        activeBoardPrompt.reason === "counter_count") &&
      (promptMeta?.transferFrom ?? transferSourceSlot) === slot;

    const isSelected =
      evolveOrderIdx >= 0 ||
      overflowOrderIdx >= 0 ||
      Boolean(isTransferSource) ||
      (mode.kind === "candy" && mode.targetSlot === slot) ||
      (mode.kind === "context" && mode.slot === slot) ||
      (selected?.kind === "field" && selected.owner === "self" && selected.slot === slot);

    const hasCandyAction = Boolean(
      handTargetActions?.some((a) => a.kind === "evolve" && Boolean(a.candy)),
    );

    let tag: { label: string; tone: "mint" | "gold" | "blue" | "purple" | "coral" } | null = null;
    if (evolveOrderIdx >= 0) {
      tag = { label: `进化 #${evolveOrderIdx + 1}`, tone: "blue" };
    } else if (overflowOrderIdx >= 0) {
      tag = { label: `弃置 #${overflowOrderIdx + 1}`, tone: "coral" };
    } else if (isTransferSource) {
      tag = { label: "移出来源", tone: "blue" };
    } else if (mode.kind === "candy" && mode.targetSlot === slot) {
      tag = { label: "已选基础", tone: "blue" };
    } else if (isEmbraceTarget) {
      tag = { label: "+1 超能 · -20", tone: "purple" };
    } else if (hasCandyAction) {
      tag = { label: "神奇糖果", tone: "gold" };
    }

    const showAbilityReady =
      !activeBoardPrompt &&
      mode.kind === "idle" &&
      !selected &&
      !drag &&
      abilityReadySlots.has(slot);

    const targetSeat = activeBoardPrompt?.targetSeat ?? promptMeta?.targetSeat;
    const dimmed = Boolean(
      (activeBoardPrompt &&
        (activeBoardPrompt.kind === "promote" ||
          (activeBoardPrompt.kind === "select_cards" && activeBoardPrompt.zone === "bench") ||
          (activeBoardPrompt.kind === "overflow" && activeBoardPrompt.overflow?.kind === "bench") ||
          (activeBoardPrompt.kind === "select_target" && targetSeat === seat)) &&
        !validTarget &&
        !isTransferSource) ||
      (mode.kind === "embrace" && !isEmbraceTarget && slot !== mode.sourceSlot),
    );

    return {
      validTarget,
      selected: isSelected,
      abilityReady: showAbilityReady,
      aiming: drag?.target === slot && (validFieldTargets.has(slot) || dragCandyTargets.has(slot)),
      dimmed,
      tag,
      allocation,
    };
  };

  const getOppSlotProps = (slot: number) => {
    const isSelectTarget =
      activeBoardPrompt?.kind === "select_target" && selectTargetMap.has(`opp:${slot}`);
    const allocation = getAllocationControl(`opp:${slot}`);
    const isAllocTarget = allocation !== null;
    const isTransferTarget =
      activeBoardPrompt?.reason === "counter_count" &&
      (promptMeta?.transferTo ?? transferTargetSlot) === slot;

    const validTarget = isSelectTarget || isAllocTarget;
    const isSelected =
      Boolean(isTransferTarget) ||
      (selected?.kind === "field" && selected.owner === "opp" && selected.slot === slot);

    const tag = isTransferTarget ? ({ label: "接收目标", tone: "coral" } as const) : null;

    return { validTarget, selected: isSelected, tag, allocation };
  };

  // Strict cost discard tray (for pair-play trainers)
  const costTrayActions = costTrayCardRef
    ? legalActions.filter(
        (a): a is Extract<Action, { kind: "trainer" }> =>
          a.kind === "trainer" && a.cards.length > 1 && a.cards[0] === costTrayCardRef,
      )
    : [];
  const requiredCostDiscards = costTrayActions[0] ? costTrayActions[0].cards.length - 1 : 0;
  const matchingCostAction = costTrayCardRef
    ? costTrayActions.find((a) => {
        const rest = a.cards.slice(1);
        return (
          rest.length === costTrayDiscards.length && rest.every((r) => costTrayDiscards.includes(r))
        );
      })
    : undefined;

  const dragHasTarget = validFieldTargets.size > 0 || dragCandyTargets.size > 0;
  const dragLocked =
    drag !== null &&
    drag.target !== null &&
    (validFieldTargets.has(drag.target) || dragCandyTargets.has(drag.target));

  return {
    controlsLocked,
    legalActions,
    rawPrompt,
    activeBoardPrompt,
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
    canPeek,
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
    requiredCostDiscards,
    matchingCostAction,
    attackAnim,
    gesture,
    drag,
    dragHasTarget,
    dragLocked,
    activeHandRef,
    directHandAction,
    validFieldTargets,
    multiCardTrainerActions,
    playableHandRefs,
    candyEvolveActions,
    candyStage2HandRefs,
    embraceActions,
    retreatActions,
    retreatAnalysis,
    discardPsychicCount,
    allocations,
    setAllocations,
    evolveBenchSelected,
    overflowBenchSelected,
    setOverflowBenchSelected,
    transferSourceSlot,
    transferTargetSlot,
    transferHoverSlot,
    setTransferHoverSlot,
    fireAction,
    submitDecision,
    handleStartRetreat,
    handleToggleRetreatDiscard,
    handleSelectHandCard,
    handleSelfFieldClick,
    handleOppFieldClick,
    handlePointerUpDrop,
    getSelfSlotProps,
    getOppSlotProps,
  };
}
