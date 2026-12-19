import { MobileStatus } from "../components/Brand";
import "./battle.css";
import { useBattleGesture, DragPreview } from "../hooks/useBattleGesture";
import { useEffect, useMemo, useState } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { type CardCatalogEntry } from "@open-poke-dojo/cards";
import { CARD_CATALOG } from "@open-poke-dojo/cards/verification";
import { CardBackSvg, CardFace, getPlaymatTheme, TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { formatClock, useBattleTimers } from "../hooks/useBattleTimers";
import { buildHudFromProjectedEntity, type ProjectedEntityShape } from "../utils/battleHud";
import { BattlePromptModals } from "../components/BattlePromptModals";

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

type SelectedSubject =
  | { kind: "hand"; ref: string; printId: number }
  | { kind: "field"; owner: "self" | "opp"; slot: number; printId: number }
  | { kind: "stadium"; printId: number }
  | null;

/** Exhaustive action-kind labeler verifying every Action["kind"] is supported by the UI. */
function describeActionKind(kind: Action["kind"]): string {
  switch (kind) {
    case "play":
      return "放置基础宝可梦";
    case "attach":
      return "附着能量";
    case "attach_batch":
      return "批量附着能量";
    case "evolve":
      return "进化";
    case "tool":
      return "装备宝可梦道具";
    case "role":
      return "切换角色附着";
    case "stadium":
      return "打出竞技场";
    case "trainer":
      return "使用训练家卡";
    case "ability":
      return "发动宝可梦特性";
    case "embrace":
      return "精神拥抱附能";
    case "assemble":
      return "组合 V-UNION";
    case "discard_self":
      return "主动弃置此卡";
    case "retreat":
      return "撤退至备战区";
    case "attack":
      return "宣告攻击";
    case "pass":
      return "结束回合";
    default: {
      const _exhaustive: never = kind;
      return String(_exhaustive);
    }
  }
}

export function BattleScreen() {
  const isMobile = useIsMobile();
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const resize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const account = useDojoStore((s) => s.account);
  const activeMatch = useDojoStore((s) => s.activeMatch);
  const matchError = useDojoStore((s) => s.matchError);
  const pausedReason = useDojoStore((s) => s.pausedReason);
  const setRoute = useDojoStore((s) => s.setRoute);
  const setActiveSeat = useDojoStore((s) => s.setActiveSeat);
  const dispatchBattleAction = useDojoStore((s) => s.dispatchBattleAction);
  const dispatchBattleDecision = useDojoStore((s) => s.dispatchBattleDecision);
  const stepAiTurn = useDojoStore((s) => s.stepAiTurn);
  const retryAiTurn = useDojoStore((s) => s.retryAiTurn);
  const concedeMatch = useDojoStore((s) => s.concedeMatch);
  const exitSpectate = useDojoStore((s) => s.exitSpectate);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);

  const [selected, setSelected] = useState<SelectedSubject>(null);
  const [system, setSystem] = useState<"settings" | "concede" | null>(null);
  const [askAttack, setAskAttack] = useState(false);
  const [confirmAttack, setConfirmAttack] = useState<Action | null>(null);
  const [aim, setAim] = useState(true);
  const [hoverPrint, setHoverPrint] = useState<number | null>(null);
  const [logFilter, setLogFilter] = useState("全部");
  const [peek, setPeek] = useState(false);
  const updateSettings = useDojoStore((s) => s.updateSettings);
  const [sidebarTab, setSidebarTab] = useState<"detail" | "log">("detail");
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [zoneModal, setZoneModal] = useState<{ title: string; prints: number[] } | null>(null);
  const [retreatModalOpen, setRetreatModalOpen] = useState(false);
  const [costTrayCardRef, setCostTrayCardRef] = useState<string | null>(null);
  const [costTrayDiscards, setCostTrayDiscards] = useState<string[]>([]);
  const [attackAnim, setAttackAnim] = useState<"self" | "opp" | null>(null);
  // Step local AI seat cleanly (remote AI runs on server)
  useEffect(() => {
    if (
      !activeMatch ||
      activeMatch.isRemote ||
      activeMatch.mode === "solo_mirror" ||
      activeMatch.aiError
    ) {
      return;
    }
    const speedMs = account.settings.animationSpeed === "fast" ? 120 : 260;
    const timer = window.setTimeout(() => {
      void stepAiTurn();
    }, speedMs);
    return () => window.clearTimeout(timer);
  }, [activeMatch, account.settings.animationSpeed, stepAiTurn]);

  // Escape closes dismissible inspector / retreat modals (never mandatory engine prompts).
  useEffect(() => {
    if (!zoneModal && !retreatModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !useDojoStore.getState().zoomCard) {
        setZoneModal(null);
        setRetreatModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoneModal, retreatModalOpen]);

  const env = activeMatch ? activeMatch.envelope : null;
  const isSpectator = Boolean(
    activeMatch?.isSpectator ||
    env?.observerRole.role === "spectator" ||
    env?.observerRole.role === "public_replay",
  );
  const isPaused = Boolean(pausedReason);
  const controlsLocked = isSpectator || isPaused;
  const timers = useBattleTimers(env, Boolean(activeMatch?.ended), isPaused);
  const seat =
    env?.observerRole.role === "player"
      ? env.observerRole.seat
      : activeMatch
        ? activeMatch.activeSeat
        : "A";
  const playmat = getPlaymatTheme(account.cosmetics.playmatId);

  const obsVersion = env?.observerVersion ?? -1;
  useEffect(() => {
    setSelected(null);
    setHoverPrint(null);
    setMobileSheetOpen(false);
    setPeek(false);
    setConfirmAttack(null);
    setSystem(null);
    setCostTrayCardRef(null);
    setCostTrayDiscards([]);
    setRetreatModalOpen(false);
  }, [obsVersion, seat]);

  const legalActions = useMemo(
    () => (controlsLocked ? [] : (env?.legalActions ?? [])),
    [env?.legalActions, controlsLocked],
  );

  // Compute playable hand card refs from real engine legalActions
  const playableHandRefs = useMemo(() => {
    const refs = new Set<string>();
    for (const action of legalActions) {
      if (
        action.kind === "play" ||
        action.kind === "attach" ||
        action.kind === "evolve" ||
        action.kind === "tool" ||
        action.kind === "role" ||
        action.kind === "stadium"
      ) {
        refs.add(action.card);
      } else if (action.kind === "trainer" && action.cards[0]) {
        refs.add(action.cards[0]);
      } else if (action.kind === "attach_batch") {
        for (const c of action.cards) refs.add(c);
      }
    }
    return refs;
  }, [legalActions]);

  const gesture = useBattleGesture(
    isMobile,
    obsVersion,
    seat,
    account.settings.dragSensitivity,
    playableHandRefs,
  );
  const { drag } = gesture;
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        useDojoStore.getState().zoomCard ||
        zoneModal ||
        retreatModalOpen
      )
        return;
      gesture.cancel();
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
      if (costTrayCardRef) setCostTrayCardRef(null);
      else if (mobileSheetOpen) setMobileSheetOpen(false);
      else setSelected(null);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  });
  const canPeek =
    !!env?.view.prompt &&
    ["select_cards", "prize"].includes(env.view.prompt.kind) &&
    !controlsLocked;
  useEffect(() => {
    if (!canPeek) return;
    const toggle = (event: KeyboardEvent) => {
      if (
        event.key === "Tab" &&
        !event.altKey &&
        !event.ctrlKey &&
        !useDojoStore.getState().zoomCard &&
        !(event.target instanceof HTMLInputElement)
      ) {
        event.preventDefault();
        setPeek((prev) => !prev);
      }
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, [canPeek]);
  const activeHandRef = drag?.ref ?? (selected?.kind === "hand" ? selected.ref : null);
  const validFieldTargets = useMemo(() => {
    const targets = new Map<number, Action>();
    if (!activeHandRef) return targets;
    for (const action of legalActions) {
      if (
        (action.kind === "attach" ||
          action.kind === "evolve" ||
          action.kind === "tool" ||
          action.kind === "role") &&
        action.card === activeHandRef
      ) {
        if (!targets.has(action.target)) {
          targets.set(action.target, action);
        }
      } else if (action.kind === "attach_batch" && action.cards.includes(activeHandRef)) {
        if (!targets.has(action.target)) {
          targets.set(action.target, action);
        }
      }
    }
    return targets;
  }, [activeHandRef, legalActions]);

  const directHandAction = useMemo(() => {
    if (!activeHandRef) return null;
    const direct = legalActions.find(
      (a) =>
        (a.kind === "play" && a.card === activeHandRef) ||
        (a.kind === "stadium" && a.card === activeHandRef) ||
        (a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === activeHandRef),
    );
    return direct ?? null;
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
  const oppSeat = seat === "A" ? "B" : "A";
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
  const retreatActions = legalActions.filter(
    (a): a is Extract<Action, { kind: "retreat" }> => a.kind === "retreat",
  );
  const assembleActions = legalActions.filter(
    (a): a is Extract<Action, { kind: "assemble" }> => a.kind === "assemble",
  );

  const fireAction = (action: Action) => {
    setMobileSheetOpen(false);
    setRetreatModalOpen(false);
    if (action.kind === "attack") {
      setAttackAnim("self");
      window.setTimeout(() => setAttackAnim(null), 420);
    }
    void dispatchBattleAction(seat, action);
  };

  const handleSelectHandCard = (ref: string, printId: number) => {
    setSelected({ kind: "hand", ref, printId });
    const multiCost = legalActions.filter(
      (a) => a.kind === "trainer" && a.cards.length > 1 && a.cards[0] === ref,
    );
    if (multiCost.length > 0) {
      setCostTrayCardRef(ref);
      setCostTrayDiscards([]);
      return;
    }
    setCostTrayCardRef(null);
    if (isMobile) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
  };

  const handleSelfFieldClick = (slot: number, printId: number) => {
    const targetedAction = validFieldTargets.get(slot);
    if (targetedAction) {
      fireAction(targetedAction);
      return;
    }
    setSelected({ kind: "field", owner: "self", slot, printId });
    if (isMobile) {
      setSidebarTab("detail");
      setMobileSheetOpen(true);
    }
  };

  /**
   * Unified field Pokémon detail & action renderer shared between default Active panel
   * and explicitly clicked Active / Bench Pokémon panels.
   */
  const renderFieldPokemonPanel = (
    card: CardCatalogEntry,
    entity: ProjectedEntityShape | null,
    owner: "self" | "opp",
    slot: number,
  ) => {
    const hud = entity ? buildHudFromProjectedEntity(entity, false) : null;
    const isSelfActive = owner === "self" && slot === 0;
    const slotAttacks = isSelfActive
      ? legalActions.filter((a): a is Extract<Action, { kind: "attack" }> => a.kind === "attack")
      : [];
    const slotAbilities =
      owner === "self"
        ? legalActions.filter(
            (a): a is Extract<Action, { kind: "ability" | "embrace" }> =>
              (a.kind === "ability" && a.target === slot) ||
              (a.kind === "embrace" && a.target === slot),
          )
        : [];
    const slotDiscardSelf =
      owner === "self"
        ? legalActions.find((a) => a.kind === "discard_self" && a.target === slot)
        : undefined;

    const attachedEnergyCount = hud?.energyCodes.length ?? 0;
    const isAsleepOrParalyzed = Boolean(
      entity?.statuses.includes("sleep") || entity?.statuses.includes("paralysis"),
    );

    const getAttackDisabledReason = (atkCostLen: number): string => {
      if (!isMyTurn) return "当前不是你的行动回合";
      if (view.turn === 1 && view.firstPlayer === seat) return "先攻首回合不能宣告攻击";
      if (entity?.statuses.includes("sleep")) return "处于睡眠状态，无法使用招式";
      if (entity?.statuses.includes("paralysis")) return "处于麻痹状态，无法使用招式";
      if (attachedEnergyCount < atkCostLen) return "能量不足，无法使用此招式";
      return "受招式或场地效果限制，本回合无法使用";
    };

    const retreatDisabledReason = !isMyTurn
      ? "当前不是你的行动回合"
      : selfPlayer.bench.length === 0
        ? "备战区为空"
        : isAsleepOrParalyzed
          ? "处于睡眠/麻痹状态，无法撤退"
          : "撤退能量不足、本回合已撤退或受效果限制";

    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
        <CardFace
          card={card}
          width={isMobile ? 142 : 202}
          density="full"
          onClick={() => setZoomCard(card)}
        />
        {hud && (
          <div
            style={{
              width: "100%",
              display: "flex",
              justifyContent: "space-between",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--ink2)",
              padding: "6px 10px",
              borderRadius: 10,
              backgroundColor: "var(--surface2)",
            }}
          >
            <span>
              HP：{hud.remainingHp}/{hud.maxHp}
              {hud.hpBonus ? ` (+${hud.hpBonus})` : ""}
            </span>
            <span>
              能量 {hud.energyCodes.length} · 道具 {hud.toolCount ?? 0}
            </span>
          </div>
        )}

        {/* Attacks on Self Active (always visible for players; hidden in read-only spectator mode) */}
        {isSelfActive && !isSpectator && card.attacksSummary.length > 0 && (
          <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
            {card.attacksSummary.map((atk) => {
              const legal = slotAttacks.find((a) => a.attack === atk.id);
              return (
                <button
                  key={atk.id}
                  type="button"
                  data-testid={`attack-btn-${atk.id}`}
                  disabled={!legal}
                  onClick={() => legal && (askAttack ? setConfirmAttack(legal) : fireAction(legal))}
                  style={{
                    width: "100%",
                    border: "none",
                    borderRadius: 11,
                    padding: "9px 12px",
                    backgroundColor: legal ? "var(--coral)" : "var(--surface2)",
                    color: legal ? "#ffffff" : "var(--ink3)",
                    textAlign: "left",
                    cursor: legal ? "pointer" : "not-allowed",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 13.5,
                      fontWeight: 800,
                    }}
                  >
                    <span>
                      {describeActionKind("attack")} · {atk.name}
                    </span>
                    {atk.damage > 0 && <span>{atk.damage}</span>}
                  </div>
                  {!legal && (
                    <div style={{ fontSize: 11, marginTop: 2 }}>
                      {getAttackDisabledReason(atk.cost.length)}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* All Legal Abilities & Embrace (no truncation) */}
        {slotAbilities.length > 0 && (
          <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
            {slotAbilities.map((ab, idx) => (
              <button
                key={`ab-${idx}`}
                type="button"
                onClick={() => fireAction(ab)}
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: 10,
                  padding: "8px 12px",
                  backgroundColor: "var(--blue)",
                  color: "#ffffff",
                  fontWeight: 800,
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                {ab.kind === "embrace"
                  ? `${describeActionKind("embrace")}（弃牌 #${ab.index + 1} -> ${ab.target === 0 ? "战斗场" : `备战 ${ab.target}`}）`
                  : `${describeActionKind("ability")}（${ab.slot}）`}
              </button>
            ))}
          </div>
        )}

        {/* discard_self action (Fossil / Doll Pokémon) */}
        {slotDiscardSelf && (
          <button
            type="button"
            data-testid="action-discard-self-btn"
            onClick={() => fireAction(slotDiscardSelf)}
            style={{
              width: "100%",
              border: "1px solid var(--coral)",
              borderRadius: 10,
              padding: "8px 12px",
              backgroundColor: "#fff1f2",
              color: "var(--coral-d)",
              fontWeight: 800,
              fontSize: 12.5,
              cursor: "pointer",
            }}
          >
            {describeActionKind("discard_self")}
          </button>
        )}

        {/* V-UNION Assemble actions when legal */}
        {isSelfActive &&
          assembleActions.map((act, idx) => (
            <button
              key={`asm-${act.group}-${idx}`}
              type="button"
              data-testid={`action-assemble-${act.group}`}
              onClick={() => fireAction(act)}
              style={{
                width: "100%",
                border: "none",
                borderRadius: 10,
                padding: "9px 12px",
                backgroundColor: "var(--navy)",
                color: "var(--yellow)",
                fontWeight: 900,
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              {describeActionKind("assemble")} · {act.group}
            </button>
          ))}

        {/* Retreat on Self Active (hidden in read-only spectator mode) */}
        {isSelfActive && !isSpectator && (
          <button
            type="button"
            data-testid="retreat-btn"
            disabled={retreatActions.length === 0}
            onClick={() => {
              if (retreatActions.length === 1) {
                fireAction(retreatActions[0]!);
              } else if (retreatActions.length > 1) {
                setRetreatModalOpen(true);
              }
            }}
            style={{
              width: "100%",
              border: "1px solid var(--line)",
              borderRadius: 10,
              padding: "8px 12px",
              backgroundColor: retreatActions.length > 0 ? "var(--surface)" : "var(--surface2)",
              color: retreatActions.length > 0 ? "var(--navy)" : "var(--ink3)",
              fontWeight: 700,
              fontSize: 12.5,
              cursor: retreatActions.length > 0 ? "pointer" : "not-allowed",
            }}
          >
            {retreatActions.length > 0
              ? `${describeActionKind("retreat")}${retreatActions.length > 1 ? "（选择目标与弃能）" : ""}`
              : `撤退（${retreatDisabledReason}）`}
          </button>
        )}
      </div>
    );
  };

  // Build selected detail panel content
  const renderDetailPanel = () => {
    const card: CardCatalogEntry | null = selected
      ? (CARD_CATALOG[selected.printId] ?? null)
      : null;

    if (!selected || !card) {
      const activeEntity =
        selfPlayer.active && !("faceDown" in selfPlayer.active) ? selfPlayer.active : null;
      const activeCard = activeEntity ? CARD_CATALOG[activeEntity.print] : null;
      if (!activeCard) return null;
      return renderFieldPokemonPanel(activeCard, activeEntity, "self", 0);
    }

    if (selected.kind === "hand") {
      const ref = selected.ref;
      const playAct = legalActions.find((a) => a.kind === "play" && a.card === ref);
      const stadiumAct = legalActions.find((a) => a.kind === "stadium" && a.card === ref);
      const trainerSingle = legalActions.find(
        (a) => a.kind === "trainer" && a.cards.length === 1 && a.cards[0] === ref,
      );
      const batchActs = legalActions.filter(
        (a): a is Extract<Action, { kind: "attach_batch" }> =>
          a.kind === "attach_batch" && a.cards.includes(ref),
      );
      const targetList = Array.from(validFieldTargets.entries());

      const unavailableReason = !isMyTurn
        ? "当前不是你的行动回合"
        : card.category === "energy"
          ? "本回合已附着过手牌能量或无合法目标"
          : card.category === "trainer" && card.subtype === "supporter"
            ? selfPlayer.supporterUsed
              ? "本回合已使用过支援者"
              : view.turn === 1 && view.firstPlayer === seat
                ? "先攻首回合不能使用支援者"
                : "当前不满足发动条件"
            : card.category === "pokemon" && card.stage !== "basic"
              ? "当前场上没有可进化的目标或刚入场回合无法进化"
              : "当前无法打出此卡";

      const hasAny =
        Boolean(playAct || stadiumAct || trainerSingle) ||
        targetList.length > 0 ||
        batchActs.length > 0 ||
        multiCardTrainerActions.length > 0;

      return (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
          <CardFace
            card={card}
            width={isMobile ? 142 : 202}
            density="full"
            onClick={() => setZoomCard(card)}
          />
          <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
            {playAct && (
              <button
                type="button"
                data-testid="action-play-basic-btn"
                onClick={() => fireAction(playAct)}
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: 11,
                  padding: "10px 14px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                放置到备战区
              </button>
            )}
            {stadiumAct && (
              <button
                type="button"
                data-testid="action-play-stadium-btn"
                onClick={() => fireAction(stadiumAct)}
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: 11,
                  padding: "10px 14px",
                  backgroundColor: "var(--mint)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                {describeActionKind("stadium")}
              </button>
            )}
            {trainerSingle && (
              <button
                type="button"
                data-testid="action-play-trainer-btn"
                onClick={() => fireAction(trainerSingle)}
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: 11,
                  padding: "10px 14px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                使用 {card.name}
              </button>
            )}
            {multiCardTrainerActions.length > 0 && (
              <button
                type="button"
                data-testid="action-open-cost-tray-btn"
                onClick={() => {
                  setCostTrayCardRef(ref);
                  setCostTrayDiscards([]);
                }}
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: 11,
                  padding: "10px 14px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  fontSize: 13.5,
                  cursor: "pointer",
                }}
              >
                选择弃置手牌并使用 {card.name}
              </button>
            )}
            {targetList.map(([targetSlot, act]) => (
              <button
                key={`${act.kind}-${targetSlot}`}
                type="button"
                data-testid={`action-target-${act.kind}-${targetSlot}`}
                onClick={() => fireAction(act)}
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: 11,
                  padding: "9px 12px",
                  backgroundColor: "var(--mint)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                {describeActionKind(act.kind)} ·{" "}
                {targetSlot === 0 ? "战斗场" : `备战位 ${targetSlot}`}
              </button>
            ))}
            {batchActs.map((act, idx) => (
              <button
                key={`batch-${idx}`}
                type="button"
                onClick={() => fireAction(act)}
                style={{
                  width: "100%",
                  border: "none",
                  borderRadius: 11,
                  padding: "9px 12px",
                  backgroundColor: "var(--blue)",
                  color: "#ffffff",
                  fontWeight: 900,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                {describeActionKind("attach_batch")}（{act.cards.length} 张 →{" "}
                {act.target === 0 ? "战斗场" : `备战位 ${act.target}`}）
              </button>
            ))}
            {!hasAny && (
              <button
                type="button"
                disabled
                style={{
                  width: "100%",
                  border: "1px solid var(--line)",
                  borderRadius: 11,
                  padding: "9px 12px",
                  backgroundColor: "var(--surface2)",
                  color: "var(--ink3)",
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: "not-allowed",
                }}
              >
                暂不可打出 · {unavailableReason}
              </button>
            )}
          </div>
        </div>
      );
    }

    if (selected.kind === "field") {
      const fieldEntity =
        selected.owner === "self"
          ? selected.slot === 0
            ? selfPlayer.active
            : selfPlayer.bench[selected.slot - 1]
          : selected.slot === 0
            ? oppPlayer.active
            : oppPlayer.bench[selected.slot - 1];
      const alive = fieldEntity && !("faceDown" in fieldEntity) ? fieldEntity : null;
      return renderFieldPokemonPanel(card, alive, selected.owner, selected.slot);
    }

    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
        <CardFace
          card={card}
          width={isMobile ? 142 : 202}
          density="full"
          onClick={() => setZoomCard(card)}
        />
      </div>
    );
  };

  // Multi-card strict cost discard tray (e.g. Ultra Ball)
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
  // Keep the centre of each card tappable. Longer hands scroll instead of
  // allowing the next card to cover that hit point.
  const handStep = Math.max(
    Math.ceil(handW * 0.6),
    Math.min(handW + 4, ((isMobile ? 332 : 640) - handW) / Math.max(1, selfPlayer.handCount - 1)),
  );
  const opponentBack = "crimson-dojo";
  const renderPiles = (opponent: boolean) => {
    const player = opponent ? oppPlayer : selfPlayer;
    const name = opponent ? oppName : selfName;
    const top = player.discard.at(-1);
    const lastCard = top === undefined ? undefined : CARD_CATALOG[top];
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
  const actionStrip = (
    <div className="action-strip">
      {(["attach", "trainer", "retreat", "stadium"] as const).map((kind, i) => (
        <span key={kind} className={legalActions.some((a) => a.kind === kind) ? "available" : ""}>
          {(isMobile ? ["能", "训", "退", "场"] : ["附能", "训练家", "撤退", "场地"])[i]}
        </span>
      ))}
    </div>
  );
  const logView = (
    <>
      <div className="battle-log-filter">
        <b>日志</b>
        {["全部", "招式", "用牌"].map((filter) => (
          <button
            key={filter}
            aria-pressed={logFilter === filter}
            onClick={() => setLogFilter(filter)}
          >
            {filter}
          </button>
        ))}
      </div>
      {[...activeMatch.logs]
        .reverse()
        .filter(
          (log) =>
            logFilter === "全部" ||
            (logFilter === "招式"
              ? /宣告攻击|点伤害|伤害指示物/
              : /使用 |弃置 |展示 |放逐至|收回|交替场上/
            ).test(log.text),
        )
        .map((log) => (
          <p key={log.id}>
            <b>第 {log.turn} 回合</b> {log.text}
          </p>
        ))}
    </>
  );
  const controls = (
    <div className="match-controls">
      <button aria-label="对战设置" onClick={() => setSystem("settings")}>
        <UiIcon name="settings" size={14} />
      </button>
      {timers && (
        <b data-testid="battle-timers">
          {formatClock(timers[seat])} / {formatClock(timers[oppSeat])}
        </b>
      )}
      {!isSpectator && activeMatch.mode === "solo_mirror" && !activeMatch.isRemote && (
        <button data-testid="battle-seat-switch-btn" onClick={() => setActiveSeat(oppSeat)}>
          切至 {oppSeat}
        </button>
      )}
      {!isSpectator && (
        <button data-testid="battle-leave-btn" onClick={() => setRoute("home")}>
          暂离
        </button>
      )}
    </div>
  );
  const players = (
    <div className="table-players">
      {[oppPlayer, selfPlayer].map((player, i) => (
        <div key={i} className="seat-info">
          <TrainerAvatar
            size={isMobile ? 30 : 34}
            attribute={(i ? seat : oppSeat) === "A" ? account.avatar : "psychic"}
            activeTurn={view.current === (i ? seat : oppSeat)}
          />
          <div>
            <b>{i ? selfName : oppName}</b>
            <small data-testid={i ? undefined : "opp-zone-counts"}>
              手牌 {player.handCount} · 牌库 {player.deck} · 剩余奖赏{" "}
              {player.prizes.filter(Boolean).length}
            </small>
          </div>
          {!isMobile && (
            <span className="remaining-prizes">
              {player.prizes.map((has, k) => (
                <i
                  key={k}
                  style={{ background: has ? (i ? "var(--blue)" : "var(--coral)") : "var(--line)" }}
                />
              ))}
            </span>
          )}
        </div>
      ))}
    </div>
  );
  const selfActiveEntity =
    selfPlayer.active && !("faceDown" in selfPlayer.active) ? selfPlayer.active : null;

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
        if (drag.blocked || controlsLocked) return;
        const slot = document
          .elementFromPoint(event.clientX, event.clientY)
          ?.closest<HTMLElement>("[data-field-slot]");
        const action = slot ? validFieldTargets.get(Number(slot.dataset.fieldSlot)) : undefined;
        if (action) fireAction(action);
        else if (drag.ready) {
          if (directHandAction) fireAction(directHandAction);
          else if (!slot && validFieldTargets.size === 1) {
            const only = Array.from(validFieldTargets.values())[0]!;
            if (only.kind === "attach" || only.kind === "evolve" || only.kind === "tool")
              fireAction(only);
            else handleSelectHandCard(drag.ref, drag.print);
          } else handleSelectHandCard(drag.ref, drag.print);
        }
      }}
      onContextMenu={(e) => {
        const el = (e.target as Element).closest<HTMLElement>("[data-card-print-id]");
        if (!el) return;
        e.preventDefault();
        gesture.cancel();
        const card = CARD_CATALOG[Number(el.dataset.cardPrintId)];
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
      {selected?.kind === "hand" && !drag && !mobileSheetOpen && validFieldTargets.size > 0 && (
        <button className="target-cancel" onClick={() => setSelected(null)}>
          选择高亮目标 · 取消
        </button>
      )}
      {drag && (
        <DragPreview
          aim={aim}
          drag={drag}
          locked={drag.target !== null && validFieldTargets.has(drag.target)}
          needsTarget={validFieldTargets.size > 0}
        />
      )}
      {/* Left / Main Battle Board (overflow: clip strictly enforced) */}
      <div
        data-testid="battle-board-root"
        className="mat"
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
          <div
            role="status"
            data-testid="battle-paused-banner"
            style={{
              position: "absolute",
              top: isSpectator ? 44 : 10,
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 42,
              width: "min(92%, 520px)",
              backgroundColor: "#fffbeb",
              border: "1.5px solid var(--yellow-d)",
              color: "var(--navy)",
              borderRadius: 12,
              padding: "8px 12px",
              fontSize: 12,
              fontWeight: 800,
              boxShadow: "0 10px 24px rgba(15,25,45,0.28)",
            }}
          >
            {pausedReason}
          </div>
        )}

        {/* AI / Engine Error Recovery Banner */}
        {!isSpectator && (activeMatch.aiError || matchError) && (
          <div
            role="alert"
            data-testid="battle-error-banner"
            style={{
              position: "absolute",
              top: 46,
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 40,
              width: "min(92%, 520px)",
              backgroundColor: "#fff1f2",
              border: "1.5px solid var(--coral)",
              color: "var(--coral-d)",
              borderRadius: 12,
              padding: "8px 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              boxShadow: "0 10px 24px rgba(15,25,45,0.28)",
            }}
          >
            <span style={{ fontSize: 12, fontWeight: 800 }}>
              {activeMatch.aiError ?? matchError}
            </span>
            <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
              {activeMatch.aiError && (
                <button
                  type="button"
                  onClick={retryAiTurn}
                  style={{
                    border: "none",
                    borderRadius: 8,
                    padding: "4px 10px",
                    backgroundColor: "var(--navy)",
                    color: "#fff",
                    fontSize: 11.5,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  重试推进
                </button>
              )}
              <button
                type="button"
                onClick={() => setSystem("concede")}
                style={{
                  border: "1px solid var(--coral)",
                  borderRadius: 8,
                  padding: "4px 10px",
                  backgroundColor: "#fff",
                  color: "var(--coral-d)",
                  fontSize: 11.5,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                结束结算
              </button>
            </div>
          </div>
        )}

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
                {players}
                {controls}
              </header>
            </>
          ) : (
            <div className="opponent-hand">
              {Array.from({ length: Math.min(oppPlayer.handCount, 12) }, (_, i) => (
                <TableBack key={i} backId={opponentBack} width={74} />
              ))}
            </div>
          )}
          {renderPiles(true)}
          <div className="table-bench">
            {oppPlayer.bench.map((mon, idx) => {
              if ("faceDown" in mon) return null;
              const entry = CARD_CATALOG[mon.print];
              if (!entry) return null;
              return (
                <CardFace
                  key={`ob-${idx}`}
                  card={entry}
                  width={benchSize(oppPlayer.bench.length)}
                  density={isMobile ? "micro" : "compact"}
                  hud={buildHudFromProjectedEntity(mon, isMobile)}
                  onClick={() => {
                    setSelected({
                      kind: "field",
                      owner: "opp",
                      slot: idx + 1,
                      printId: mon.print,
                    });
                    if (isMobile) {
                      setSidebarTab("detail");
                      setMobileSheetOpen(true);
                    }
                  }}
                />
              );
            })}
            {Array.from({ length: Math.max(0, 5 - oppPlayer.bench.length) }, (_, i) => (
              <i key={i} style={{ width: benchSize(5) }} />
            ))}
          </div>
          <div className="table-active">
            {" "}
            {oppPlayer.active &&
              !("faceDown" in oppPlayer.active) &&
              CARD_CATALOG[oppPlayer.active.print] && (
                <div className={attackAnim === "self" ? "opd-hit-shake" : ""}>
                  <CardFace
                    card={CARD_CATALOG[oppPlayer.active.print]!}
                    width={oppActiveW}
                    density="compact"
                    hud={buildHudFromProjectedEntity(oppPlayer.active, false)}
                    onClick={() => {
                      const p =
                        oppPlayer.active && !("faceDown" in oppPlayer.active)
                          ? oppPlayer.active.print
                          : 0;
                      if (p) {
                        setSelected({ kind: "field", owner: "opp", slot: 0, printId: p });
                        if (isMobile) {
                          setSidebarTab("detail");
                          setMobileSheetOpen(true);
                        }
                      }
                    }}
                  />
                </div>
              )}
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
        <div className="table-mid">
          {view.stadium && CARD_CATALOG[view.stadium.print] && (
            <button
              type="button"
              onClick={() => setZoomCard(CARD_CATALOG[view.stadium!.print]!)}
              style={{
                position: "absolute",
                left: isMobile ? 10 : "calc(50% + 94px)",
                top: "50%",
                transform: "translateY(-50%)",
                border: "none",
                background: isMobile ? "rgba(27,42,74,0.88)" : "none",
                color: "#ffffff",
                borderRadius: isMobile ? 999 : 8,
                padding: isMobile ? "4px 10px" : 0,
                fontSize: 11,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              {isMobile ? (
                CARD_CATALOG[view.stadium.print]!.name
              ) : (
                <CardFace card={CARD_CATALOG[view.stadium.print]!} width={62} density="micro" />
              )}
            </button>
          )}

          {turnBadge}
          {!isSpectator && (
            <button
              className="endbtn"
              data-testid="pass-turn-btn"
              disabled={!passAction}
              onClick={() => passAction && fireAction(passAction)}
            >
              {describeActionKind("pass")}
            </button>
          )}
        </div>
        <div
          className="table-half own"
          style={{
            backgroundImage: `radial-gradient(#ffffff4d 1.5px,transparent 1.6px),${playmat.playerGradient}`,
            color: playmat.textColor,
          }}
        >
          {/* Frosted Drop Zone Hint */}
          {!controlsLocked && directHandAction && activeHandRef && (
            <button
              type="button"
              data-testid="frosted-drop-zone"
              onClick={() => fireAction(directHandAction)}
              style={{
                position: "absolute",
                top: 8,
                right: isMobile ? 10 : 20,
                zIndex: 18,
                border: "2px dashed var(--mint)",
                borderRadius: 12,
                padding: "6px 12px",
                backgroundColor: "rgba(255,255,255,0.78)",
                backdropFilter: "blur(6px)",
                color: "var(--navy)",
                fontSize: 12,
                fontWeight: 900,
                cursor: "pointer",
              }}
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
            {" "}
            {selfActiveEntity && CARD_CATALOG[selfActiveEntity.print] && (
              <div
                className={attackAnim === "self" ? "opd-lunge-up" : ""}
                data-field-slot={0}
                data-aiming={drag?.target === 0 && validFieldTargets.has(0)}
              >
                <CardFace
                  card={CARD_CATALOG[selfActiveEntity.print]!}
                  width={activeW}
                  density="compact"
                  validTarget={validFieldTargets.has(0)}
                  selected={
                    selected?.kind === "field" && selected.owner === "self" && selected.slot === 0
                  }
                  hud={buildHudFromProjectedEntity(selfActiveEntity, false)}
                  onClick={() => handleSelfFieldClick(0, selfActiveEntity.print)}
                />
              </div>
            )}
          </div>
          <div className="table-bench">
            {selfPlayer.bench.map((mon, idx) => {
              if ("faceDown" in mon) return null;
              const entry = CARD_CATALOG[mon.print];
              if (!entry) return null;
              const targetSlot = idx + 1;
              return (
                <div
                  key={`sb-${idx}`}
                  data-field-slot={targetSlot}
                  data-aiming={drag?.target === targetSlot && validFieldTargets.has(targetSlot)}
                >
                  <CardFace
                    card={entry}
                    width={benchSize(selfPlayer.bench.length)}
                    density={isMobile ? "micro" : "compact"}
                    validTarget={validFieldTargets.has(targetSlot)}
                    selected={
                      selected?.kind === "field" &&
                      selected.owner === "self" &&
                      selected.slot === targetSlot
                    }
                    hud={buildHudFromProjectedEntity(mon, isMobile)}
                    onClick={() => handleSelfFieldClick(targetSlot, mon.print)}
                  />
                </div>
              );
            })}
            {Array.from({ length: Math.max(0, 5 - selfPlayer.bench.length) }, (_, i) => (
              <i key={i} style={{ width: benchSize(5) }} />
            ))}
          </div>
          {renderPiles(false)}
          {isMobile && (
            <div className="hand-bar">
              {actionStrip}
              <b>手牌 {selfPlayer.handCount}</b>
              <button
                data-testid="mobile-battle-drawer-btn"
                onClick={() => {
                  setSidebarTab("log");
                  setMobileSheetOpen(true);
                }}
              >
                <UiIcon name="log" size={14} />
                {isSpectator ? "牌面与日志" : "操作与日志"}
              </button>
            </div>
          )}
          <div className="table-hand">
            {" "}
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
                      const card = CARD_CATALOG[item.print];
                      if (!card) return null;
                      const isPlayable = playableHandRefs.has(item.ref);
                      const isSelected = selected?.kind === "hand" && selected.ref === item.ref;

                      return (
                        <div
                          key={item.ref}
                          data-testid={`hand-card-slot-${idx}`}
                          data-hand-ref={item.ref}
                          data-dragging={drag?.ref === item.ref}
                          style={{
                            flexShrink: 0,
                            marginLeft: idx ? handStep - handW : 0,
                            transform: isSelected ? "translateY(-12px) scale(1.05)" : "none",
                            transition: "transform 0.18s ease",
                            zIndex: isSelected ? 20 : idx + 1,
                          }}
                        >
                          <CardFace
                            card={card}
                            width={handW}
                            density={isMobile ? "micro" : "compact"}
                            playable={isPlayable}
                            selected={isSelected}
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
      </div>
      {/* Desktop Right Sidebar */}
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
          {players}
          {actionStrip}
          <section className="table-inspect">
            {selected ? (
              renderDetailPanel()
            ) : hoverPrint && CARD_CATALOG[hoverPrint] && !drag ? (
              <div style={{ margin: "auto" }}>
                <CardFace card={CARD_CATALOG[hoverPrint]!} width={202} density="full" />
              </div>
            ) : (
              <button
                className="link-btn"
                onClick={() => {
                  if (selfActiveEntity)
                    setSelected({
                      kind: "field",
                      owner: "self",
                      slot: 0,
                      printId: selfActiveEntity.print,
                    });
                }}
              >
                选择卡牌
              </button>
            )}
          </section>
          <section className="table-log">{logView} </section>
        </aside>
      )}
      {/* Mobile Bottom Sheet Drawer */}
      {isMobile && mobileSheetOpen && (
        <div
          onClick={() => setMobileSheetOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 75,
            backgroundColor: "rgba(15,25,45,0.5)",
            display: "flex",
            alignItems: "flex-end",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxHeight: "76vh",
              backgroundColor: "var(--surface)",
              borderRadius: "20px 20px 0 0",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "12px 16px",
                borderBottom: "1px solid var(--line)",
              }}
            >
              <div style={{ display: "flex", gap: 8 }}>
                {(["detail", "log"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSidebarTab(t)}
                    style={{
                      border: "none",
                      borderRadius: 8,
                      padding: "5px 10px",
                      backgroundColor: sidebarTab === t ? "var(--navy)" : "var(--surface2)",
                      color: sidebarTab === t ? "#ffffff" : "var(--ink2)",
                      fontSize: 12.5,
                      fontWeight: 800,
                    }}
                  >
                    {t === "detail" ? "卡牌操作" : "对局日志"}
                  </button>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                {!isSpectator && (
                  <button
                    type="button"
                    onClick={() => setSystem("concede")}
                    style={{
                      border: "none",
                      background: "none",
                      color: "var(--coral-d)",
                      fontSize: 12,
                      fontWeight: 800,
                    }}
                  >
                    结算
                  </button>
                )}
                <button
                  type="button"
                  data-testid="mobile-battle-sheet-close"
                  aria-label="关闭操作面板"
                  onClick={() => setMobileSheetOpen(false)}
                  style={{ border: "none", background: "none", color: "var(--ink2)" }}
                >
                  <UiIcon name="close" size={18} />
                </button>
              </div>
            </div>
            <div style={{ padding: 14, overflowY: "auto" }}>
              {sidebarTab === "detail" ? (
                renderDetailPanel()
              ) : (
                <div className="table-log">{logView}</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Bounded Scrollable Half-Board Strict Cost Discard Tray (e.g. Ultra Ball) */}
      {costTrayCardRef && requiredCostDiscards > 0 && (
        <div
          data-testid="ultra-ball-discard-tray"
          style={{
            position: "fixed",
            left: 0,
            right: isMobile ? 0 : 300,
            bottom: 0,
            maxHeight: "min(48vh, 340px)",
            zIndex: 80,
            backgroundColor: "rgba(27, 42, 74, 0.94)",
            backdropFilter: "blur(10px)",
            color: "#ffffff",
            borderRadius: "20px 20px 0 0",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              padding: isMobile ? "10px 12px" : "12px 20px",
              borderBottom: "1px solid rgba(255,255,255,0.14)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 800 }}>
              选择 {requiredCostDiscards} 张手牌作为弃置代价（{costTrayDiscards.length}/
              {requiredCostDiscards}）
            </span>
            <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => {
                  setCostTrayCardRef(null);
                  setCostTrayDiscards([]);
                }}
                style={{
                  border: "1px solid rgba(255,255,255,0.28)",
                  borderRadius: 9,
                  padding: "6px 12px",
                  backgroundColor: "transparent",
                  color: "#ffffff",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                取消
              </button>
              <button
                type="button"
                disabled={!matchingCostAction}
                onClick={() => {
                  if (matchingCostAction) {
                    fireAction(matchingCostAction);
                    setCostTrayCardRef(null);
                    setCostTrayDiscards([]);
                  }
                }}
                style={{
                  border: "none",
                  borderRadius: 9,
                  padding: "6px 14px",
                  backgroundColor: matchingCostAction ? "var(--yellow)" : "rgba(255,255,255,0.2)",
                  color: matchingCostAction ? "var(--navy)" : "rgba(255,255,255,0.5)",
                  fontSize: 12.5,
                  fontWeight: 900,
                  cursor: matchingCostAction ? "pointer" : "not-allowed",
                }}
              >
                确认弃置并发动
              </button>
            </div>
          </div>
          <div
            style={{
              flex: 1,
              minHeight: 0,
              overflowX: isMobile ? "hidden" : "auto",
              overflowY: isMobile ? "auto" : "hidden",
              padding: isMobile ? "10px 12px 14px" : "12px 20px 16px",
            }}
          >
            <div
              style={
                isMobile
                  ? { display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }
                  : {
                      display: "flex",
                      flexWrap: "nowrap",
                      gap: 10,
                      width: "max-content",
                      margin: "0 auto",
                    }
              }
            >
              {(selfPlayer.hand ?? [])
                .filter((c) => c.ref !== costTrayCardRef)
                .map((item) => {
                  const card = CARD_CATALOG[item.print];
                  if (!card) return null;
                  const picked = costTrayDiscards.includes(item.ref);
                  return (
                    <div
                      key={item.ref}
                      style={{
                        position: "relative",
                        width: isMobile ? "100%" : 100,
                        flexShrink: 0,
                      }}
                    >
                      <CardFace
                        card={card}
                        width="100%"
                        density="compact"
                        selected={picked}
                        onClick={() =>
                          setCostTrayDiscards((prev) =>
                            prev.includes(item.ref)
                              ? prev.filter((x) => x !== item.ref)
                              : prev.length < requiredCostDiscards
                                ? [...prev, item.ref]
                                : prev,
                          )
                        }
                      />
                      {picked && (
                        <span
                          style={{
                            position: "absolute",
                            top: 4,
                            right: 4,
                            backgroundColor: "var(--coral)",
                            color: "#ffffff",
                            fontSize: 10,
                            fontWeight: 800,
                            padding: "1px 6px",
                            borderRadius: 999,
                          }}
                        >
                          弃置
                        </span>
                      )}
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* Retreat Destination & Energy Payment Picker Modal */}
      {retreatModalOpen && retreatActions.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="选择撤退目标与弃置能量"
          data-testid="retreat-picker-modal"
          onClick={() => setRetreatModalOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 88,
            backgroundColor: "rgba(15,25,45,0.68)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(94vw, 520px)",
              maxHeight: "82vh",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 18,
              overflowY: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 12,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                选择撤退方案（换上备战宝可梦并支付能量）
              </h3>
              <button
                type="button"
                aria-label="关闭撤退选择"
                onClick={() => setRetreatModalOpen(false)}
                style={{ border: "none", background: "none", cursor: "pointer" }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {retreatActions.map((act, idx) => {
                const targetMon = selfPlayer.bench[act.bench];
                const targetName =
                  targetMon && !("faceDown" in targetMon)
                    ? (CARD_CATALOG[targetMon.print]?.name ?? `备战 #${act.bench + 1}`)
                    : `备战 #${act.bench + 1}`;
                const discardNames = act.discard.map((attIdx) => {
                  const pid = selfActiveEntity?.attachments[attIdx];
                  return pid
                    ? (CARD_CATALOG[pid]?.name ?? `能量 #${attIdx + 1}`)
                    : `能量 #${attIdx + 1}`;
                });
                return (
                  <button
                    key={`retreat-opt-${idx}`}
                    type="button"
                    onClick={() => fireAction(act)}
                    style={{
                      border: "1.5px solid var(--line)",
                      borderRadius: 12,
                      padding: "10px 14px",
                      backgroundColor: "var(--surface2)",
                      textAlign: "left",
                      cursor: "pointer",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: "var(--navy)" }}>
                        换上备战位 {act.bench + 1} · {targetName}
                      </div>
                      <div style={{ fontSize: 11.5, color: "var(--ink2)", marginTop: 2 }}>
                        {discardNames.length > 0
                          ? `弃置能量：${discardNames.join(" + ")}`
                          : "免费撤退（无需弃置能量）"}
                      </div>
                    </div>
                    <UiIcon name="arrow-right" size={16} color="var(--blue)" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Discard Pile Inspector Modal */}
      {zoneModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoneModal.title}
          onClick={() => setZoneModal(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 88,
            backgroundColor: "rgba(15,25,45,0.7)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(94vw, 640px)",
              maxHeight: "82vh",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 18,
              overflowY: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 14,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                {zoneModal.title} ({zoneModal.prints.length})
              </h3>
              <button
                type="button"
                aria-label={zoneModal.title.endsWith("放逐区") ? "关闭放逐区" : "关闭弃牌堆"}
                onClick={() => setZoneModal(null)}
                style={{ border: "none", background: "none", cursor: "pointer" }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            {zoneModal.prints.length === 0 ? (
              <p style={{ color: "var(--ink2)", fontSize: 13 }}>该区域暂无卡牌。</p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(5, 1fr)",
                  gap: 10,
                }}
              >
                {zoneModal.prints.map((pid, idx) => {
                  const card = CARD_CATALOG[pid];
                  if (!card) return null;
                  return (
                    <CardFace
                      key={`${pid}-${idx}`}
                      card={card}
                      width="100%"
                      density="compact"
                      onClick={() => setZoomCard(card)}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {(system || confirmAttack) && (
        <div
          className="notice-shade"
          onClick={() => {
            setSystem(null);
            setConfirmAttack(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            className="card-box battle-system"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="box-hd">
              <h3>
                {system === "settings"
                  ? "对战设置"
                  : system === "concede"
                    ? "确认结束并结算？"
                    : "确认使用招式？"}
              </h3>
              <button
                aria-label="关闭"
                className="ico-btn"
                onClick={() => {
                  setSystem(null);
                  setConfirmAttack(null);
                }}
              >
                <UiIcon name="close" />
              </button>
            </div>
            {system === "settings" ? (
              <>
                <label>
                  快速动画
                  <input
                    type="checkbox"
                    checked={account.settings.animationSpeed === "fast"}
                    onChange={(e) =>
                      updateSettings({ animationSpeed: e.target.checked ? "fast" : "standard" })
                    }
                  />
                </label>
                <label>
                  招式二次确认
                  <input
                    type="checkbox"
                    checked={askAttack}
                    onChange={(e) => setAskAttack(e.target.checked)}
                  />
                </label>
                <label>
                  拖动瞄准线
                  <input type="checkbox" checked={aim} onChange={(e) => setAim(e.target.checked)} />
                </label>
              </>
            ) : (
              <div className="res-acts">
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    setSystem(null);
                    setConfirmAttack(null);
                  }}
                >
                  取消
                </button>
                <button
                  className="btn btn-y"
                  data-testid="confirm-battle-action"
                  onClick={() => {
                    if (system === "concede" && !isSpectator) concedeMatch();
                    else if (confirmAttack && legalActions.includes(confirmAttack))
                      fireAction(confirmAttack);
                    setConfirmAttack(null);
                    setSystem(null);
                  }}
                >
                  {system === "concede" ? "确认投降" : "使用招式"}
                </button>
              </div>
            )}
          </section>
        </div>
      )}
      {canPeek && (
        <button className="peek-button" data-testid="peek-board" onClick={() => setPeek(!peek)}>
          {peek ? "返回选择" : "查看场上"}
        </button>
      )}
      {peek && canPeek && (
        <div
          className="peek-shield"
          onClick={(e) => {
            const cardEl = document
              .elementsFromPoint(e.clientX, e.clientY)
              .find((el) => el.matches(".mat [data-card-print-id]"));
            const card = CARD_CATALOG[Number(cardEl?.getAttribute("data-card-print-id"))];
            if (card) setZoomCard(card);
          }}
        />
      )}
      {/* Live Engine Prompt Modals (never shown to spectators or when paused on unresolved ruling) */}
      {!controlsLocked && (
        <div hidden={peek && canPeek}>
          <BattlePromptModals
            seat={seat}
            envelope={env}
            cardBackId={account.cosmetics.cardBackId}
            isMobile={isMobile}
            onSubmitDecision={(dec) => void dispatchBattleDecision(seat, dec)}
          />
        </div>
      )}
    </div>
  );
}
