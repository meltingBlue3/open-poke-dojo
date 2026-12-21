import { useEffect, useMemo, useRef, useState } from "react";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import { CardBackSvg, CardFace, getPlaymatTheme, UiIcon } from "@open-poke-dojo/ui";
import { MobileStatus } from "../components/Brand";
import { BattlePromptModals } from "../components/BattlePromptModals";
import { BattleAuxModals } from "../components/battle/BattleAuxModals";
import { BattleFieldCard, type AllocationSlotControl } from "../components/battle/BattleFieldCard";
import {
  BattleBoardOverlays,
  renderBoardGuideBanner,
} from "../components/battle/BattleBoardOverlays";
import { BattleInspectorPanel, BattleLogSection } from "../components/battle/BattleInspectorPanel";
import {
  PlayerLockBadge,
  PlayerStatusList,
  SoloMirrorBar,
  TurnQuotaStrip,
} from "../components/battle/BattleTurnHud";
import {
  analyzeRetreatState,
  asLiveEntity,
  benchIndexFromSearchRef,
  buildAllocateTargetMap,
  canPeekBoard,
  countDiscardBasicPsychic,
  describeActionKind,
  describePeekSummary,
  getAbilityReadySlots,
  getCandyEvolveActions,
  getPlayableHandRefs,
  getValidFieldTargetsForHand,
  isBoardDirectPrompt,
  resolvePromptTarget,
  shouldExitEmbraceMode,
  slotHasContextActions,
  type BoardInteractionMode,
  type SelectedSubject,
} from "../components/battle/battleTypes";
import { DragPreview, useBattleGesture } from "../hooks/useBattleGesture";
import { formatClock, useBattleTimers } from "../hooks/useBattleTimers";
import { useIsMobile } from "../hooks/useViewport";
import { useBattleSession } from "../services/battleSession";
import "./battle.css";

function TableBack({ backId, width }: { backId: string; width: number }) {
  if (backId !== "classic-blue" && backId !== "crimson-dojo")
    return <CardBackSvg backId={backId} width={width} />;
  return (
    <div
      role="img"
      aria-label="卡背"
      className={backId === "crimson-dojo" ? "table-back red" : "table-back"}
      style={{ width, fontSize: width / 10 }}
    />
  );
}

export function BattleScreen() {
  const isMobile = useIsMobile();
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const resize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  const {
    account,
    activeMatch,
    commandPending,
    matchError,
    pausedReason,
    soloAutoSwitch = true,
    setSoloAutoSwitch,
    setRoute,
    setActiveSeat,
    dispatchBattleDecision,
    concedeMatch,
    exitSpectate,
    setZoomCard,
    catalog,
    dispatchBattleAction,
    updateSettings,
    zoomCard,
  } = useBattleSession();

  const boardRef = useRef<HTMLDivElement | null>(null);
  const [selected, setSelected] = useState<SelectedSubject>(null);
  const [mode, setMode] = useState<BoardInteractionMode>({ kind: "idle" });
  const [system, setSystem] = useState<"settings" | "concede" | null>(null);
  const [askAttack, setAskAttack] = useState(false);
  const [confirmAttack, setConfirmAttack] = useState<Action | null>(null);
  const [aim, setAim] = useState(true);
  const [hoverPrint, setHoverPrint] = useState<number | null>(null);
  const [logFilter, setLogFilter] = useState("全部");
  const [peek, setPeek] = useState(false);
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

  const env = activeMatch ? activeMatch.envelope : null;
  const isSpectator = Boolean(
    activeMatch?.isSpectator ||
    env?.observerRole.role === "spectator" ||
    env?.observerRole.role === "public_replay",
  );
  const isPaused = Boolean(pausedReason);
  const controlsLocked = isSpectator || isPaused || commandPending;
  const timers = useBattleTimers(env, Boolean(activeMatch?.ended), isPaused);
  const seat: SeatId =
    env?.observerRole.role === "player"
      ? env.observerRole.seat
      : activeMatch
        ? activeMatch.activeSeat
        : "A";
  const playmat = getPlaymatTheme(account.cosmetics.playmatId);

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

  // Reset UI state on seat change; preserve continuous Embrace mode across obsVersion bumps!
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

  // Automatically exit Embrace mode once no embrace actions remain or turn/prompt shifts (never during commandPending)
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
    isMobile,
    obsVersion,
    seat,
    account.settings.dragSensitivity,
    playableHandRefs,
  );
  const { drag } = gesture;

  // Escape closes dismissible inspector / sub-modes / popovers (never mandatory engine prompts)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || zoomCard) return;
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
    zoomCard,
    zoneModal,
    system,
    confirmAttack,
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
        !zoomCard &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        setPeek((prev) => !prev);
      }
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [canPeek, zoomCard]);

  const activeHandRef = drag?.ref ?? (selected?.kind === "hand" ? selected.ref : null);
  const validFieldTargets = useMemo(
    () => getValidFieldTargetsForHand(activeHandRef, legalActions),
    [activeHandRef, legalActions],
  );

  // When dragging a Rare Candy, also compute eligible Basic targets for drag preview highlight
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

  if (!activeMatch || !env) {
    return (
      <div style={{ padding: 32, textAlign: "center" }}>
        <p>当前没有进行中的实战对局。</p>
        <button type="button" onClick={() => setRoute("play")}>
          前往对战大厅
        </button>
      </div>
    );
  }

  const view = env.view;
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const selfPlayer = view.players[seat];
  const oppPlayer = view.players[oppSeat];
  const selfName = seat === "A" ? activeMatch.seatAName : activeMatch.seatBName;
  const oppName = oppSeat === "A" ? activeMatch.seatAName : activeMatch.seatBName;
  const isMyTurn =
    !controlsLocked &&
    view.current === seat &&
    view.window === "M" &&
    !view.prompt &&
    !view.waiting;
  const passAction = legalActions.find((a) => a.kind === "pass") ?? null;
  const useStadium = legalActions.find((a) => a.kind === "use_stadium");
  const stadiumCard = view.stadium && catalog[view.stadium.print];
  const toolsSuppressed = Boolean(view.stadium?.toolsSuppressed);
  const selfActiveEntity = asLiveEntity(selfPlayer.active);

  const abilityReadySlots = getAbilityReadySlots(legalActions, selfPlayer, catalog);
  const discardPsychicCount = countDiscardBasicPsychic(selfPlayer, catalog);
  const visualEmbraceActions =
    !isSpectator && !isPaused
      ? (env.legalActions ?? []).filter(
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

  // Candy mode derived targets & Stage 2 hand refs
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

  // Board-direct mandatory prompt target maps
  const selectTargetMap = new Map<string, string>();
  if (activeBoardPrompt?.kind === "select_target") {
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

  const allocateSlotToOptionIdx = buildAllocateTargetMap(activeBoardPrompt, catalog, seat, env);

  // --- Action & Decision Dispatchers ---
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

    // 1. Inside Rare Candy flow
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

    // 2. Clicking a playable Rare Candy starts Candy mode
    if (candyEvolveActions.some((a) => a.candy === ref)) {
      setCostTrayCardRef(null);
      setSelected({ kind: "hand", ref, printId });
      setMode({ kind: "candy", candyRef: ref, targetSlot: null, stage2Ref: null });
      return;
    }

    // 3. Multi-card strict cost trainer (e.g. pair-play)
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

    // 4. Ordinary hand card selection
    setCostTrayCardRef(null);
    setMode({ kind: "idle" });
    setSelected({ kind: "hand", ref, printId });
    const targets = getValidFieldTargetsForHand(ref, legalActions);
    // On Mobile: only open bottom drawer if card has NO board targets; targeted cards stay board-direct!
    if (isMobile && targets.size === 0) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
  };

  const handleSelfFieldClick = (slot: number, printId: number) => {
    // Priority 1: Mandatory board-direct engine prompts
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

    // Priority 2: Retreat Step 2 bench selection
    if (mode.kind === "retreat") {
      if (slot > 0 && retreatAnalysis.matchedDiscard !== null) {
        const act = retreatAnalysis.findActionForBenchSlot(slot);
        if (act) fireAction(act);
      }
      return;
    }

    // Priority 3: Gardevoir ex Embrace continuous board-direct charging
    if (mode.kind === "embrace") {
      if (controlsLocked) return;
      const act = embraceActions.find((a) => a.target === slot);
      if (act) fireAction(act);
      return;
    }

    // Priority 4: Rare Candy Basic target selection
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

    // Priority 5: Targeted hand card click-to-apply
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

    // Priority 6: Open in-board context action popover only if slot has interactive actions
    setSelected({ kind: "field", owner: "self", slot, printId });
    if (slotHasContextActions(slot, isSpectator, selfPlayer, legalActions, catalog)) {
      setMode((prev) =>
        prev.kind === "context" && prev.slot === slot
          ? { kind: "idle" }
          : { kind: "context", slot },
      );
    } else {
      setMode({ kind: "idle" });
      if (isMobile) {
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
    if (isMobile) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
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

  // Board scale & sizing (preserving exact 960×800 Web and 390×844 Mobile reference layout)
  const sidebarWidth = Math.min(320, viewport.w * 0.3);
  const scale = isMobile
    ? Math.min(viewport.w / 390, viewport.h / 844)
    : Math.min((viewport.w - sidebarWidth) / 960, viewport.h / 800);
  const activeW = isMobile ? 92 : 110;
  const oppActiveW = isMobile ? 86 : 110;
  const benchSize = (count: number) => (count > 5 ? (isMobile ? 38 : 72) : isMobile ? 56 : 88);
  const handW = isMobile ? 64 : 108;
  const pileW = isMobile ? 38 : 72;
  const prizeW = isMobile ? 17 : 44;
  const handStep = Math.max(
    Math.ceil(handW * 0.6),
    Math.min(handW + 4, ((isMobile ? 332 : 640) - handW) / Math.max(1, selfPlayer.handCount - 1)),
  );
  const opponentBack = "crimson-dojo";

  const renderPiles = (opponent: boolean) => {
    const player = opponent ? oppPlayer : selfPlayer;
    const name = opponent ? oppName : selfName;
    const top = player.discard.at(-1);
    const lastCard = top === undefined ? undefined : catalog[top];
    return (
      <>
        <div className="table-piles" data-count={player.deck}>
          <div className="pile-stack">
            <TableBack
              backId={opponent ? opponentBack : account.cosmetics.cardBackId}
              width={pileW}
            />
            <span>{player.deck}</span>
          </div>
          <button
            type="button"
            className="pile-stack discard-stack"
            data-count={player.discard.length}
            style={{ width: pileW }}
            aria-label={opponent ? "查看对手弃牌堆" : "查看我方弃牌堆"}
            data-testid={opponent ? "opp-discard-btn" : "self-discard-btn"}
            onClick={() => setZoneModal({ title: name + " 弃牌堆", prints: player.discard })}
          >
            {lastCard && <CardFace card={lastCard} width="100%" density="micro" />}
            <span>弃 {player.discard.length}</span>
          </button>
        </div>
        <button
          type="button"
          className="lost-zone"
          aria-label={name + " 放逐区"}
          onClick={() => setZoneModal({ title: name + " 放逐区", prints: player.lostZone })}
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor">
            <ellipse cx="8" cy="8" rx="5" ry="7" transform="rotate(35 8 8)" />
            <ellipse cx="8" cy="8" rx="5" ry="7" transform="rotate(-35 8 8)" />
          </svg>
          放逐 {player.lostZone.length}
        </button>
      </>
    );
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
    return {
      count,
      canInc: used < total && count < maxPer,
      canDec: count > 0,
      onInc: () =>
        setAllocations((prev) =>
          prev.map((v, i) => (i === allocOptIdx && used < total && v < maxPer ? v + 1 : v)),
        ),
      onDec: () =>
        setAllocations((prev) => prev.map((v, i) => (i === allocOptIdx ? Math.max(0, v - 1) : v))),
    };
  };

  // Helper to compute visual states for any self field slot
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

  // Helper to compute visual states for any opponent field slot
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

    return {
      validTarget,
      selected: isSelected,
      tag,
      allocation,
    };
  };

  const turnBadge = (
    <span className="turn-badge" data-testid="battle-turn-badge">
      第 {view.turn} 回合 ·{" "}
      {isSpectator
        ? view.current === "A"
          ? activeMatch.seatAName
          : activeMatch.seatBName
        : view.current === seat
          ? "你的回合"
          : "对手回合"}
    </span>
  );

  const quotaStrip = (
    <TurnQuotaStrip
      selfPlayer={selfPlayer}
      view={view}
      seat={seat}
      isMyTurn={isMyTurn}
      isMobile={isMobile}
    />
  );

  const controls = (
    <div
      className="match-controls"
      data-mirror={!isSpectator && activeMatch.mode === "solo_mirror"}
    >
      <button type="button" aria-label="对战设置" onClick={() => setSystem("settings")}>
        <UiIcon name="settings" size={14} />
      </button>
      {timers && (
        <b data-testid="battle-timers">
          {formatClock(timers[seat])} / {formatClock(timers[oppSeat])}
        </b>
      )}
      {!isSpectator && (
        <button type="button" data-testid="battle-leave-btn" onClick={() => setRoute("home")}>
          暂离
        </button>
      )}
    </div>
  );

  const soloBar =
    !isSpectator && activeMatch.mode === "solo_mirror" ? (
      <SoloMirrorBar
        seat={seat}
        seatAName={activeMatch.seatAName}
        seatBName={activeMatch.seatBName}
        otherSeatPending={activeMatch.otherSeatPending}
        commandPending={commandPending}
        autoSwitch={soloAutoSwitch}
        isMobile={isMobile}
        onSelectSeat={setActiveSeat}
        onToggleAutoSwitch={(v) => setSoloAutoSwitch?.(v)}
      />
    ) : null;

  const playersEl = (
    <PlayerStatusList
      isMobile={isMobile}
      seat={seat}
      oppSeat={oppSeat}
      selfName={selfName}
      oppName={oppName}
      selfPlayer={selfPlayer}
      oppPlayer={oppPlayer}
      currentTurnSeat={view.current}
      accountAvatar={account.avatar}
    />
  );

  const inspectorEl = (
    <BattleInspectorPanel
      isMobile={isMobile}
      isSpectator={isSpectator}
      seat={seat}
      view={view}
      selfPlayer={selfPlayer}
      oppPlayer={oppPlayer}
      catalog={catalog}
      legalActions={legalActions}
      isMyTurn={isMyTurn}
      selected={selected}
      hoverPrint={drag ? null : hoverPrint}
      validFieldTargets={validFieldTargets}
      candyEvolveForSelected={Boolean(
        selected?.kind === "hand" && candyEvolveActions.some((a) => a.candy === selected.ref),
      )}
      multiCardTrainerActions={multiCardTrainerActions}
      onFireAction={fireAction}
      onOpenCostTray={(ref) => {
        setCostTrayCardRef(ref);
        setCostTrayDiscards([]);
      }}
      onZoomCard={setZoomCard}
    />
  );

  const guideBannerCommonProps = {
    isMobile,
    isSpectator,
    oppSeat,
    oppName,
    envelope: env,
    catalog,
    selfPlayer,
    mode,
    selected,
    activePrompt: activeBoardPrompt,
    retreatAnalysis,
    discardPsychicCount,
    validHandTargetCount: validFieldTargets.size,
    allocations,
    evolveBenchSelected,
    overflowBenchSelected,
    otherSeatPending: activeMatch.otherSeatPending,
    commandPending,
    onSetMode: setMode,
    onCancelMode: () => {
      setMode({ kind: "idle" });
      setSelected(null);
    },
    onSubmitDecision: submitDecision,
    onResetAllocations: () => setAllocations((prev) => prev.map(() => 0)),
    onResetOverflowBench: () => setOverflowBenchSelected([]),
    onOpenMobileInspector: () => {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    },
    onSwitchSeat: setActiveSeat,
  };

  const mobileGuideBanner = isMobile ? renderBoardGuideBanner(guideBannerCommonProps) : null;

  const dragHasTarget = validFieldTargets.size > 0 || dragCandyTargets.size > 0;
  const dragLocked =
    drag !== null &&
    drag.target !== null &&
    (validFieldTargets.has(drag.target) || dragCandyTargets.has(drag.target));

  return (
    <div
      className={isMobile ? "match mobile-match" : "match web-match"}
      data-testid="battle-screen"
      onPointerOver={(e) => {
        if (isMobile || !account.settings.hoverPreview || drag || selected) return;
        const face = (e.target as Element).closest<HTMLElement>(".mat [data-card-print-id]");
        setHoverPrint(face ? Number(face.dataset.cardPrintId) : null);
      }}
      onPointerLeave={() => setHoverPrint(null)}
      onPointerDownCapture={(e) => {
        setHoverPrint(null);
        gesture.start(e);
      }}
      onPointerUpCapture={(event) => {
        if (!drag || !gesture.hasPointer() || !event.isPrimary || event.button !== 0) return;
        gesture.cancel();
        if (drag.blocked || controlsLocked || activeBoardPrompt) return;
        const slotEl = document
          .elementFromPoint(event.clientX, event.clientY)
          ?.closest<HTMLElement>("[data-field-slot]");
        const slotNum = slotEl ? Number(slotEl.dataset.fieldSlot) : null;

        // Dropping Rare Candy onto an eligible Basic advances straight to picking Stage 2 in hand
        if (slotNum !== null && dragCandyTargets.has(slotNum)) {
          setSelected({ kind: "hand", ref: drag.ref, printId: drag.print });
          setMode({
            kind: "candy",
            candyRef: drag.ref,
            targetSlot: slotNum,
            stage2Ref: null,
          });
          return;
        }

        const slotActions = slotNum !== null ? validFieldTargets.get(slotNum) : undefined;
        if (slotActions && slotActions.length > 0) {
          if (slotActions.length === 1) {
            fireAction(slotActions[0]!);
          } else {
            setMode({
              kind: "hand_multi_action",
              cardRef: drag.ref,
              targetSlot: slotNum!,
              actions: slotActions,
            });
          }
          return;
        }

        if (drag.ready) {
          if (directHandAction) {
            fireAction(directHandAction);
          } else if (slotNum === null && validFieldTargets.size === 1) {
            const [onlySlot, onlyActions] = Array.from(validFieldTargets.entries())[0]!;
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
                cardRef: drag.ref,
                targetSlot: onlySlot,
                actions: onlyActions,
              });
            } else {
              handleSelectHandCard(drag.ref, drag.print);
            }
          } else {
            handleSelectHandCard(drag.ref, drag.print);
          }
        }
      }}
      onContextMenu={(e) => {
        const el = (e.target as Element).closest<HTMLElement>("[data-card-print-id]");
        if (!el) return;
        e.preventDefault();
        gesture.cancel();
        const card = catalog[Number(el.dataset.cardPrintId)];
        if (card) setZoomCard(card);
      }}
      data-battle-window={view.window}
      data-battle-turn={view.turn}
      data-battle-current={view.current ?? ""}
      style={{
        height: "100dvh",
        width: "100%",
        overflow: "clip",
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
        backgroundColor: "var(--navy)",
      }}
    >
      {drag && (
        <DragPreview aim={aim} drag={drag} locked={dragLocked} needsTarget={dragHasTarget} />
      )}

      {/* Left / Main Battle Board (overflow: clip strictly enforced) */}
      <div
        ref={boardRef}
        data-testid="battle-board-root"
        className="mat"
        onClick={(e) => {
          const target = e.target as Element;
          if (
            !target.closest("[data-card-print-id]") &&
            !target.closest(".field-action-popover") &&
            !target.closest(".retreat-energy-strip") &&
            !target.closest(".board-guide-banner")
          ) {
            if (mode.kind === "context" || mode.kind === "hand_multi_action") {
              setMode({ kind: "idle" });
            }
          }
        }}
        style={{
          zoom: scale,
          flex: 1,
          minWidth: 0,
          height: "100%",
          overflow: "clip",
          display: "flex",
          flexDirection: "column",
          position: "relative",
        }}
      >
        {/* Spectator Read-Only Banner */}
        {isSpectator && (
          <div
            data-testid="spectator-banner"
            style={{
              backgroundColor: "rgba(27,42,74,0.96)",
              color: "#ffffff",
              padding: isMobile ? "6px 10px" : "7px 18px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              borderBottom: "1px solid rgba(255,255,255,0.16)",
              flexShrink: 0,
              zIndex: 35,
            }}
          >
            <span style={{ fontSize: isMobile ? 11.5 : 12.5, fontWeight: 800 }}>
              观战模式 · 公开视角
              {activeMatch.roomCode ? ` · 房号 ${activeMatch.roomCode}` : ""}
            </span>
            <button
              type="button"
              data-testid="exit-spectate-btn"
              onClick={exitSpectate}
              style={{
                border: "1px solid rgba(255,255,255,0.34)",
                borderRadius: 8,
                padding: "3px 10px",
                backgroundColor: "rgba(255,255,255,0.12)",
                color: "var(--yellow)",
                fontSize: 11.5,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              退出观战
            </button>
          </div>
        )}

        {/* Unresolved Ruling Safe Pause Banner */}
        {pausedReason && (
          <div role="status" data-testid="battle-paused-banner" className="board-alert-banner warn">
            {pausedReason}
          </div>
        )}

        {/* AI / Engine Error Recovery Banner */}
        {!isSpectator && matchError && (
          <div role="alert" data-testid="battle-error-banner" className="board-alert-banner error">
            <span>{matchError}</span>
            <button type="button" onClick={() => setSystem("concede")}>
              结束结算
            </button>
          </div>
        )}

        {/* Opponent Half */}
        <div
          className="table-half opponent"
          style={{
            backgroundImage: `radial-gradient(#ffffff47 1.5px,transparent 1.6px),${playmat.opponentGradient}`,
            color: playmat.textColor,
          }}
        >
          {isMobile ? (
            <>
              <MobileStatus />
              <header className="mobile-players">
                {playersEl}
                {controls}
              </header>
              {soloBar}
            </>
          ) : (
            <div className="opponent-hand">
              {Array.from({ length: Math.min(oppPlayer.handCount, 12) }, (_, i) => (
                <TableBack key={i} backId={opponentBack} width={74} />
              ))}
            </div>
          )}

          {/* Opponent continuous player lock badge on board */}
          <div className="board-half-lock opp">
            <PlayerLockBadge locks={oppPlayer.locks} side="opp" />
          </div>

          {renderPiles(true)}

          <div className="table-bench">
            {oppPlayer.bench.map((mon, idx) => {
              const live = asLiveEntity(mon);
              if (!live) return null;
              const entry = catalog[live.print];
              if (!entry) return null;
              const slot = idx + 1;
              const stateProps = getOppSlotProps(slot);
              return (
                <BattleFieldCard
                  key={`ob-${idx}`}
                  owner="opp"
                  slot={slot}
                  entity={live}
                  card={entry}
                  catalog={catalog}
                  width={benchSize(oppPlayer.bench.length)}
                  isMobile={isMobile}
                  toolsSuppressed={toolsSuppressed}
                  validTarget={stateProps.validTarget}
                  selected={stateProps.selected}
                  tag={stateProps.tag}
                  allocation={stateProps.allocation}
                  onClick={() => handleOppFieldClick(slot, live.print)}
                  onHoverChange={
                    activeBoardPrompt?.reason === "counter_target"
                      ? (hovering) => setTransferHoverSlot(hovering ? slot : null)
                      : undefined
                  }
                />
              );
            })}
            {Array.from({ length: Math.max(0, 5 - oppPlayer.bench.length) }, (_, i) => (
              <i key={i} style={{ width: benchSize(5) }} />
            ))}
          </div>

          <div className="table-active">
            {(() => {
              const oppActive = asLiveEntity(oppPlayer.active);
              const oppCard = oppActive ? catalog[oppActive.print] : undefined;
              if (!oppActive || !oppCard) return null;
              const stateProps = getOppSlotProps(0);
              return (
                <BattleFieldCard
                  owner="opp"
                  slot={0}
                  entity={oppActive}
                  card={oppCard}
                  catalog={catalog}
                  width={oppActiveW}
                  isMobile={isMobile}
                  toolsSuppressed={toolsSuppressed}
                  validTarget={stateProps.validTarget}
                  selected={stateProps.selected}
                  lungeClass={attackAnim === "self" ? "opd-hit-shake" : ""}
                  tag={stateProps.tag}
                  allocation={stateProps.allocation}
                  onClick={() => handleOppFieldClick(0, oppActive.print)}
                  onHoverChange={
                    activeBoardPrompt?.reason === "counter_target"
                      ? (hovering) => setTransferHoverSlot(hovering ? 0 : null)
                      : undefined
                  }
                />
              );
            })()}
          </div>

          <div className="table-prizes" data-count={oppPlayer.prizes.filter(Boolean).length}>
            {oppPlayer.prizes.map((has, idx) => (
              <div
                className="prize-slot"
                key={idx}
                style={{ width: prizeW, aspectRatio: "1 / 1.3967" }}
              >
                {has && <TableBack backId={opponentBack} width={prizeW} />}
              </div>
            ))}
          </div>
        </div>

        {/* Center Seam (preserves exact y=356 desktop / y=416 mobile pass button alignment) */}
        <div
          className={`table-mid ${mobileGuideBanner ? "has-mobile-guide" : ""}`.trim()}
          data-has-spectator={isSpectator ? "true" : "false"}
        >
          {mobileGuideBanner ? (
            mobileGuideBanner
          ) : (
            <>
              {stadiumCard && (
                <div className="table-stadium">
                  <button
                    type="button"
                    className="table-stadium-card"
                    aria-label={`查看竞技场 · ${stadiumCard.name}`}
                    onClick={() => {
                      setSelected({ kind: "stadium", printId: stadiumCard.printId });
                      setZoomCard(stadiumCard);
                    }}
                  >
                    {isMobile ? (
                      stadiumCard.name
                    ) : (
                      <CardFace card={stadiumCard} width={62} density="micro" />
                    )}
                  </button>
                  {toolsSuppressed && (
                    <span className="table-tool-lock" data-testid="tools-suppressed">
                      <UiIcon name="lock" size={10} />
                      道具失效
                    </span>
                  )}
                  {useStadium && (
                    <button
                      type="button"
                      className="table-stadium-use"
                      data-testid="use-stadium-btn"
                      aria-label={`发动竞技场 · ${stadiumCard.name}`}
                      onClick={() => fireAction(useStadium)}
                    >
                      发动
                    </button>
                  )}
                </div>
              )}
              {turnBadge}
            </>
          )}
          {!isSpectator && (
            <button
              type="button"
              className="endbtn"
              data-testid="pass-turn-btn"
              disabled={!passAction}
              onClick={() => passAction && fireAction(passAction)}
            >
              {describeActionKind("pass")}
            </button>
          )}
        </div>

        {/* Own Half */}
        <div
          className="table-half own"
          style={{
            backgroundImage: `radial-gradient(#ffffff4d 1.5px,transparent 1.6px),${playmat.playerGradient}`,
            color: playmat.textColor,
          }}
        >
          {/* Own continuous player lock badge on board (Budew / Frillish / Jellicent ex) */}
          <div className="board-half-lock self">
            <PlayerLockBadge locks={selfPlayer.locks} side="self" />
          </div>

          {/* Frosted Drop Zone Hint for non-targeted playable hand cards */}
          {!controlsLocked && !activeBoardPrompt && directHandAction && activeHandRef && (
            <button
              type="button"
              data-testid="frosted-drop-zone"
              className="frosted-drop-zone"
              onClick={() => fireAction(directHandAction)}
            >
              点击释放打出
            </button>
          )}

          <div className="table-prizes" data-count={selfPlayer.prizes.filter(Boolean).length}>
            {selfPlayer.prizes.map((has, idx) => (
              <div
                className="prize-slot"
                key={idx}
                style={{ width: prizeW, aspectRatio: "1 / 1.3967" }}
              >
                {has && <TableBack backId={account.cosmetics.cardBackId} width={prizeW} />}
              </div>
            ))}
          </div>

          <div className="table-active">
            {selfActiveEntity &&
              catalog[selfActiveEntity.print] &&
              (() => {
                const stateProps = getSelfSlotProps(0);
                return (
                  <BattleFieldCard
                    owner="self"
                    slot={0}
                    entity={selfActiveEntity}
                    card={catalog[selfActiveEntity.print]!}
                    catalog={catalog}
                    width={activeW}
                    isMobile={isMobile}
                    toolsSuppressed={toolsSuppressed}
                    validTarget={stateProps.validTarget}
                    selected={stateProps.selected}
                    abilityReady={stateProps.abilityReady}
                    aiming={stateProps.aiming}
                    dimmed={stateProps.dimmed}
                    lungeClass={attackAnim === "self" ? "opd-lunge-up" : ""}
                    tag={stateProps.tag}
                    allocation={stateProps.allocation}
                    onClick={() => handleSelfFieldClick(0, selfActiveEntity.print)}
                  />
                );
              })()}
          </div>

          <div className="table-bench">
            {selfPlayer.bench.map((mon, idx) => {
              const live = asLiveEntity(mon);
              if (!live) return null;
              const entry = catalog[live.print];
              if (!entry) return null;
              const targetSlot = idx + 1;
              const stateProps = getSelfSlotProps(targetSlot);
              return (
                <BattleFieldCard
                  key={`sb-${idx}`}
                  owner="self"
                  slot={targetSlot}
                  entity={live}
                  card={entry}
                  catalog={catalog}
                  width={benchSize(selfPlayer.bench.length)}
                  isMobile={isMobile}
                  toolsSuppressed={toolsSuppressed}
                  validTarget={stateProps.validTarget}
                  selected={stateProps.selected}
                  abilityReady={stateProps.abilityReady}
                  aiming={stateProps.aiming}
                  dimmed={stateProps.dimmed}
                  tag={stateProps.tag}
                  allocation={stateProps.allocation}
                  onClick={() => handleSelfFieldClick(targetSlot, live.print)}
                />
              );
            })}
            {Array.from({ length: Math.max(0, 5 - selfPlayer.bench.length) }, (_, i) => (
              <i key={i} style={{ width: benchSize(5) }} />
            ))}
          </div>

          {renderPiles(false)}

          {isMobile && (
            <div className="hand-bar">
              {quotaStrip}
              <b>手牌 {selfPlayer.handCount}</b>
              <button
                type="button"
                data-testid="mobile-battle-drawer-btn"
                onClick={() => {
                  setSidebarTab("log");
                  setMobileSheetOpen(true);
                }}
              >
                <UiIcon name="log" size={14} />
                {isSpectator ? "牌面与日志" : "详情与日志"}
              </button>
            </div>
          )}

          {/* Player Hand */}
          <div className="table-hand">
            <div
              data-testid="player-hand"
              style={{
                width: "100%",
                overflowX: "auto",
                overflowY: "visible",
                display: "flex",
                justifyContent: "flex-start",
                padding: isMobile ? "6px 6px 0" : "2px 6px 0",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: 0,
                  width: "max-content",
                  margin: "0 auto",
                }}
              >
                {isSpectator || selfPlayer.hand === null
                  ? Array.from({ length: selfPlayer.handCount }).map((_, idx) => (
                      <div
                        key={`hidden-hand-${idx}`}
                        data-testid={`spectator-hand-back-${idx}`}
                        style={{ flexShrink: 0 }}
                      >
                        <CardBackSvg
                          backId={account.cosmetics.cardBackId}
                          width={isMobile ? 42 : 68}
                        />
                      </div>
                    ))
                  : selfPlayer.hand.map((item, idx) => {
                      const card = catalog[item.print];
                      if (!card) return null;
                      const inCandyStage2Step = mode.kind === "candy" && mode.targetSlot !== null;
                      const isCandyStage2Pick =
                        mode.kind === "candy" && candyStage2HandRefs.has(item.ref);
                      const isPlayable = inCandyStage2Step
                        ? isCandyStage2Pick
                        : playableHandRefs.has(item.ref);
                      const isSelected =
                        (selected?.kind === "hand" && selected.ref === item.ref) ||
                        (mode.kind === "candy" &&
                          (mode.candyRef === item.ref || mode.stage2Ref === item.ref));
                      const isDimmed =
                        inCandyStage2Step && !isCandyStage2Pick && item.ref !== mode.candyRef;

                      return (
                        <div
                          key={item.ref}
                          data-testid={`hand-card-slot-${idx}`}
                          data-hand-ref={item.ref}
                          data-dragging={drag?.ref === item.ref}
                          style={{
                            flexShrink: 0,
                            marginLeft: idx ? handStep - handW : 0,
                            transform:
                              isSelected || (inCandyStage2Step && isCandyStage2Pick)
                                ? "translateY(-12px) scale(1.05)"
                                : "none",
                            transition: "transform 0.18s ease",
                            zIndex: isSelected ? 20 : idx + 1,
                          }}
                        >
                          <CardFace
                            card={card}
                            width={handW}
                            density={isMobile ? "micro" : "compact"}
                            playable={isPlayable && !inCandyStage2Step}
                            validTarget={inCandyStage2Step && isCandyStage2Pick}
                            selected={isSelected}
                            dimmed={isDimmed}
                            onClick={() => handleSelectHandCard(item.ref, item.print)}
                          />
                        </div>
                      );
                    })}
              </div>
            </div>
          </div>
          {isMobile && <div className="m-home" />}
        </div>

        {/* Zero-scrim In-Board Overlays (banners, retreat strip, Munkidori connector, context popover) */}
        <BattleBoardOverlays
          {...guideBannerCommonProps}
          boardRef={boardRef}
          seat={seat}
          oppPlayer={oppPlayer}
          legalActions={legalActions}
          isMyTurn={isMyTurn}
          retreatActions={retreatActions}
          embraceActions={embraceActions}
          transferSourceSlot={transferSourceSlot}
          transferTargetSlot={transferTargetSlot}
          transferHoverSlot={transferHoverSlot}
          askAttack={askAttack}
          scale={scale}
          onFireAction={fireAction}
          onRequestConfirmAttack={setConfirmAttack}
          onToggleRetreatDiscard={handleToggleRetreatDiscard}
          onStartRetreat={handleStartRetreat}
          onZoomCard={setZoomCard}
        />
      </div>

      {/* Desktop Right Sidebar (Card Inspector + Attached Details + Log) */}
      {!isMobile && (
        <aside
          data-testid="battle-right-sidebar"
          style={{
            width: sidebarWidth,
            flexShrink: 0,
            backgroundColor: "var(--surface)",
            borderLeft: "1px solid var(--line)",
            display: "flex",
            flexDirection: "column",
            height: "100dvh",
          }}
        >
          <div className="battle-tools">
            {controls}
            {!isSpectator && (
              <button
                type="button"
                data-testid="concede-btn"
                title="结束并结算"
                aria-label="结束并结算"
                onClick={() => setSystem("concede")}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="2"
                >
                  <path d="M5 22V3h14l-3 5 3 5H5" />
                </svg>
              </button>
            )}
          </div>
          {soloBar}
          {playersEl}
          {quotaStrip}
          <section className="table-inspect">{inspectorEl}</section>
          <section className="table-log">
            <BattleLogSection
              logs={activeMatch.logs}
              filter={logFilter}
              onChangeFilter={setLogFilter}
            />
          </section>
        </aside>
      )}

      <BattleAuxModals
        isMobile={isMobile}
        isSpectator={isSpectator}
        catalog={catalog}
        selfPlayer={selfPlayer}
        logs={activeMatch.logs}
        logFilter={logFilter}
        onChangeLogFilter={setLogFilter}
        sidebarTab={sidebarTab}
        onChangeSidebarTab={setSidebarTab}
        mobileSheetOpen={mobileSheetOpen}
        onCloseMobileSheet={() => setMobileSheetOpen(false)}
        inspectorEl={inspectorEl}
        costTrayCardRef={costTrayCardRef}
        costTrayDiscards={costTrayDiscards}
        requiredCostDiscards={requiredCostDiscards}
        matchingCostAction={matchingCostAction}
        onToggleCostDiscard={(ref) =>
          setCostTrayDiscards((prev) =>
            prev.includes(ref)
              ? prev.filter((x) => x !== ref)
              : prev.length < requiredCostDiscards
                ? [...prev, ref]
                : prev,
          )
        }
        onCancelCostTray={() => {
          setCostTrayCardRef(null);
          setCostTrayDiscards([]);
        }}
        onConfirmCostTray={(action) => {
          fireAction(action);
          setCostTrayCardRef(null);
          setCostTrayDiscards([]);
        }}
        zoneModal={zoneModal}
        onCloseZoneModal={() => setZoneModal(null)}
        system={system}
        confirmAttack={confirmAttack}
        legalActions={legalActions}
        animationSpeed={account.settings.animationSpeed}
        askAttack={askAttack}
        aim={aim}
        onSetSystem={setSystem}
        onClearSystemAndAttack={() => {
          setSystem(null);
          setConfirmAttack(null);
        }}
        onToggleFastAnim={(fast) => updateSettings({ animationSpeed: fast ? "fast" : "standard" })}
        onToggleAskAttack={setAskAttack}
        onToggleAim={setAim}
        onConcede={concedeMatch}
        onFireAction={fireAction}
        onZoomCard={setZoomCard}
      />

      {/* Board Peek Shield & Floating Restore Bar for off-board modals */}
      {peek && canPeek && (
        <>
          <div
            className="peek-shield"
            data-testid="peek-shield"
            style={{ right: isMobile ? 0 : sidebarWidth }}
            onClick={(e) => {
              const under = document.elementsFromPoint(e.clientX, e.clientY);
              const passthrough = under.find((el) =>
                el.matches('.discard-stack, .lost-zone, [data-testid="mobile-battle-drawer-btn"]'),
              ) as HTMLElement | undefined;
              if (passthrough) {
                passthrough.click();
                return;
              }
              const cardEl = under.find((el) => el.matches(".mat [data-card-print-id]"));
              const printId = Number(cardEl?.getAttribute("data-card-print-id"));
              const card = catalog[printId];
              if (card) setZoomCard(card);
            }}
          />
          <div
            className="peek-bar"
            data-testid="peek-bar"
            style={isMobile ? undefined : { left: `calc((100% - ${sidebarWidth}px) / 2)` }}
          >
            <UiIcon name="eye" size={14} />
            <b>{peekSummary || describePeekSummary(rawPrompt, 0, catalog, env)}</b>
            <button
              type="button"
              className="peek-restore-btn"
              data-testid="peek-restore-btn"
              onClick={() => setPeek(false)}
            >
              返回选择
            </button>
          </div>
        </>
      )}

      {/* Off-board Prompt Modals (board-direct prompts are handled zero-scrim above) */}
      {!controlsLocked && (
        <div hidden={peek && canPeek}>
          <BattlePromptModals
            seat={seat}
            envelope={env}
            cardBackId={account.cosmetics.cardBackId}
            isMobile={isMobile}
            boardDirectHandled
            onTogglePeek={() => setPeek(true)}
            onPeekSummaryChange={setPeekSummary}
            onSubmitDecision={submitDecision}
          />
        </div>
      )}
    </div>
  );
}
