import { useEffect, useMemo, useState } from "react";
import { getPlaymatTheme } from "@open-poke-dojo/ui";
import { useBattleSession } from "../../services/battleSession";
import { useIsMobile } from "../../hooks/useViewport";
import { useBattleTimers } from "../../hooks/useBattleTimers";

export function usePreMatchState() {
  const isMobile = useIsMobile();
  const {
    account,
    activeMatch,
    commandPending,
    matchError,
    pausedReason,
    setRoute,
    setActiveSeat,
    dispatchBattleDecision,
    concedeMatch,
    exitSpectate,
    setZoomCard,
    catalog,
  } = useBattleSession();

  const [coinSpinning, setCoinSpinning] = useState(true);
  const [selectedActiveRef, setSelectedActiveRef] = useState<string>("");
  const [selectedBenchRefs, setSelectedBenchRefs] = useState<string[]>([]);
  const [bonusCount, setBonusCount] = useState<number>(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setCoinSpinning(false), 950);
    return () => window.clearTimeout(timer);
  }, []);

  const env = activeMatch ? activeMatch.envelope : null;
  const isSpectator = Boolean(
    activeMatch?.isSpectator ||
    env?.observerRole.role === "spectator" ||
    env?.observerRole.role === "public_replay",
  );
  const seat =
    env?.observerRole.role === "player"
      ? env.observerRole.seat
      : activeMatch
        ? activeMatch.activeSeat
        : "A";
  const isPaused = Boolean(pausedReason);
  const prompt = isSpectator || isPaused ? null : (env?.prompt ?? null);
  const promptGen = prompt?.generation ?? -1;
  const timers = useBattleTimers(env, Boolean(activeMatch?.ended), isPaused);

  // Reset local placement draft when seat or prompt generation changes
  useEffect(() => {
    setSelectedActiveRef("");
    setSelectedBenchRefs([]);
    setBonusCount(prompt?.kind === "bonus" ? prompt.max : 0);
  }, [seat, promptGen, prompt?.kind, prompt?.max]);

  const playmat = getPlaymatTheme(account.cosmetics.playmatId);

  const legalActiveSet = useMemo(() => {
    if (!prompt || prompt.kind !== "placement") return new Set<string>();
    return new Set(prompt.options.map(String));
  }, [prompt]);

  const legalBenchSet = useMemo(() => {
    if (!prompt || (prompt.kind !== "placement" && prompt.kind !== "supplement")) {
      return new Set<string>();
    }
    const source = prompt.benchOptions ?? prompt.options;
    return new Set(source.map(String));
  }, [prompt]);
  return {
    isMobile,
    account,
    activeMatch,
    commandPending,
    matchError,
    pausedReason,
    setRoute,
    setActiveSeat,
    dispatchBattleDecision,
    concedeMatch,
    exitSpectate,
    setZoomCard,
    catalog,
    coinSpinning,
    selectedActiveRef,
    setSelectedActiveRef,
    selectedBenchRefs,
    setSelectedBenchRefs,
    bonusCount,
    setBonusCount,
    env,
    isSpectator,
    seat,
    isPaused,
    prompt,
    timers,
    playmat,
    legalActiveSet,
    legalBenchSet,
  } as const;
}

type Draft = ReturnType<typeof usePreMatchState>;

export function preparePreMatch(
  draft: Draft & { activeMatch: NonNullable<Draft["activeMatch"]>; env: NonNullable<Draft["env"]> },
) {
  const {
    activeMatch,
    selectedActiveRef,
    setSelectedActiveRef,
    selectedBenchRefs,
    setSelectedBenchRefs,
    env,
    seat,
    prompt,
    legalActiveSet,
    legalBenchSet,
  } = draft;
  const view = env.view;
  const selfPlayer = view.players[seat];
  const oppSeat = seat === "A" ? "B" : "A";
  const oppPlayer = view.players[oppSeat];
  const selfName = seat === "A" ? activeMatch.seatAName : activeMatch.seatBName;
  const oppName = oppSeat === "A" ? activeMatch.seatAName : activeMatch.seatBName;

  const handleToggleHandCard = (ref: string) => {
    if (!prompt) return;
    if (prompt.kind === "placement") {
      if (selectedActiveRef === ref) {
        setSelectedActiveRef("");
        return;
      }
      if (selectedBenchRefs.includes(ref)) {
        setSelectedBenchRefs((prev) => prev.filter((r) => r !== ref));
        return;
      }
      if (!selectedActiveRef && legalActiveSet.has(ref)) {
        setSelectedActiveRef(ref);
      } else if (legalBenchSet.has(ref) && selectedBenchRefs.length < prompt.max) {
        setSelectedBenchRefs((prev) => [...prev, ref]);
      }
      return;
    }
    if (prompt.kind === "supplement" && legalBenchSet.has(ref)) {
      setSelectedBenchRefs((prev) =>
        prev.includes(ref)
          ? prev.filter((r) => r !== ref)
          : prev.length < prompt.max
            ? [...prev, ref]
            : prev,
      );
    }
  };

  const canConfirmPlacement =
    prompt?.kind === "placement" &&
    selectedActiveRef !== "" &&
    legalActiveSet.has(selectedActiveRef);
  return {
    ...draft,
    view,
    selfPlayer,
    oppSeat,
    oppPlayer,
    selfName,
    oppName,
    handleToggleHandCard,
    canConfirmPlacement,
  } as const;
}

export type PreMatchModel = ReturnType<typeof preparePreMatch>;

export type PreMatchPromptModel = PreMatchModel & {
  prompt: NonNullable<PreMatchModel["prompt"]>;
};
