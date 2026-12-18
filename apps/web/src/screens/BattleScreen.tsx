import { useEffect, useMemo, useRef, useState } from "react";
import type { Action } from "@open-poke-dojo/engine";
import { CARD_CATALOG, type CardCatalogEntry } from "@open-poke-dojo/cards";
import { CardBackSvg, CardFace, getPlaymatTheme, TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { formatClock, useBattleTimers } from "../hooks/useBattleTimers";
import { buildHudFromProjectedEntity, type ProjectedEntityShape } from "../utils/battleHud";
import { BattlePromptModals } from "../components/BattlePromptModals";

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
  const [sidebarTab, setSidebarTab] = useState<"detail" | "log">("detail");
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [discardModal, setDiscardModal] = useState<{ title: string; prints: number[] } | null>(
    null,
  );
  const [retreatModalOpen, setRetreatModalOpen] = useState(false);
  const [costTrayCardRef, setCostTrayCardRef] = useState<string | null>(null);
  const [costTrayDiscards, setCostTrayDiscards] = useState<string[]>([]);
  const [attackAnim, setAttackAnim] = useState<"self" | "opp" | null>(null);
  const [draggedHandRef, setDraggedHandRef] = useState<string | null>(null);
  const handSwipeStart = useRef<{ x: number; y: number } | null>(null);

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
    if (!discardModal && !retreatModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDiscardModal(null);
        setRetreatModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [discardModal, retreatModalOpen]);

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

  const activeHandRef = draggedHandRef ?? (selected?.kind === "hand" ? selected.ref : null);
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
    if (isMobile) setMobileSheetOpen(true);
  };

  const handleSelfFieldClick = (slot: number, printId: number) => {
    const targetedAction = validFieldTargets.get(slot);
    if (targetedAction) {
      fireAction(targetedAction);
      return;
    }
    setSelected({ kind: "field", owner: "self", slot, printId });
    if (isMobile) setMobileSheetOpen(true);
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
                  onClick={() => legal && fireAction(legal)}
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

  const activeW = isMobile ? 92 : 110;
  const oppActiveW = isMobile ? 86 : 110;
  const benchW = isMobile ? 56 : 88;
  const handW = isMobile ? 64 : 108;
  const pileW = isMobile ? 38 : 72;
  const prizeW = isMobile ? 17 : 44;

  const selfActiveEntity =
    selfPlayer.active && !("faceDown" in selfPlayer.active) ? selfPlayer.active : null;

  return (
    <div
      data-testid="battle-screen"
      data-battle-window={view.window}
      data-battle-turn={view.turn}
      data-battle-current={view.current ?? ""}
      style={{
        height: "100vh",
        width: "100%",
        overflow: "clip",
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
        backgroundColor: "var(--navy)",
      }}
    >
      {/* Left / Main Battle Board (overflow: clip strictly enforced) */}
      <div
        data-testid="battle-board-root"
        style={{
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
                onClick={concedeMatch}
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

        {/* Opponent Half */}
        <div
          style={{
            flex: isMobile ? "0 0 41%" : "0 0 40%",
            minHeight: 0,
            background: playmat.opponentGradient,
            color: playmat.textColor,
            padding: isMobile ? "6px 10px 6px" : "4px 18px 4px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            position: "relative",
          }}
        >
          {/* Opponent Top Strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <TrainerAvatar
                attribute={oppSeat === "A" ? account.avatar : "psychic"}
                size={isMobile ? 32 : 38}
                activeTurn={view.current === oppSeat}
              />
              <div>
                <div style={{ fontSize: isMobile ? 12.5 : 14, fontWeight: 900 }}>{oppName}</div>
                <div
                  data-testid="opp-zone-counts"
                  style={{ fontSize: 11, opacity: 0.8, fontWeight: 700 }}
                >
                  手牌 {oppPlayer.handCount} · 牌库 {oppPlayer.deck} · 剩余奖赏{" "}
                  {oppPlayer.prizes.filter(Boolean).length}
                </div>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                flexWrap: "wrap",
                justifyContent: "flex-end",
              }}
            >
              {timers && (
                <span
                  data-testid="battle-timers"
                  style={{
                    backgroundColor: "rgba(27,42,74,0.82)",
                    color: "var(--yellow)",
                    padding: "4px 9px",
                    borderRadius: 999,
                    fontSize: isMobile ? 10.5 : 11.5,
                    fontWeight: 800,
                    whiteSpace: "nowrap",
                  }}
                >
                  {formatClock(timers[seat])} / {formatClock(timers[oppSeat])}
                </span>
              )}

              <span
                data-testid="battle-turn-badge"
                style={{
                  backgroundColor: "rgba(27,42,74,0.82)",
                  color: "#ffffff",
                  padding: "4px 10px",
                  borderRadius: 999,
                  fontSize: 11.5,
                  fontWeight: 800,
                }}
              >
                T{view.turn} ·{" "}
                {isSpectator
                  ? `${view.current === "A" ? activeMatch.seatAName : activeMatch.seatBName} 回合`
                  : view.current === seat
                    ? "行动中"
                    : "对手回合"}
              </span>

              {!isSpectator && activeMatch.mode === "solo_mirror" && !activeMatch.isRemote && (
                <button
                  type="button"
                  data-testid="battle-seat-switch-btn"
                  onClick={() => setActiveSeat(oppSeat)}
                  style={{
                    border: "1px solid rgba(255,255,255,0.45)",
                    borderRadius: 9,
                    padding: "4px 9px",
                    backgroundColor: "rgba(27,42,74,0.82)",
                    color: "var(--yellow)",
                    fontSize: 11.5,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  切至 {oppSeat === "A" ? "A" : "B"}
                </button>
              )}

              {!isSpectator && (
                <button
                  type="button"
                  data-testid="battle-leave-btn"
                  onClick={() => setRoute("home")}
                  style={{
                    border: "none",
                    borderRadius: 9,
                    padding: "4px 9px",
                    backgroundColor: "rgba(255,255,255,0.78)",
                    color: "var(--navy)",
                    fontSize: 11.5,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  暂离
                </button>
              )}
            </div>
          </div>

          {/* Opponent Field: 3-column flanks */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: "grid",
              gridTemplateColumns: isMobile ? "auto 1fr auto" : "156px 1fr 104px",
              alignItems: "center",
              gap: isMobile ? 6 : 10,
            }}
          >
            {/* Opponent Deck & Discard (left flank) */}
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ position: "relative", width: pileW }}>
                <CardBackSvg backId={account.cosmetics.cardBackId} width={pileW} />
                <span
                  style={{
                    position: "absolute",
                    bottom: 2,
                    right: 2,
                    backgroundColor: "rgba(27,42,74,0.86)",
                    color: "#fff",
                    fontSize: isMobile ? 9 : 10,
                    fontWeight: 800,
                    padding: "0 4px",
                    borderRadius: 5,
                  }}
                >
                  {oppPlayer.deck}
                </span>
              </div>
              <button
                type="button"
                aria-label="查看对手弃牌堆"
                onClick={() =>
                  setDiscardModal({ title: `${oppName} 弃牌堆`, prints: oppPlayer.discard })
                }
                style={{
                  position: "relative",
                  width: pileW,
                  aspectRatio: "1 / 1.3967",
                  borderRadius: 6,
                  border: "1.5px dashed rgba(27,42,74,0.28)",
                  backgroundColor: "rgba(255,255,255,0.28)",
                  padding: 0,
                  cursor: "pointer",
                  overflow: "hidden",
                }}
              >
                {oppPlayer.discard.length > 0 && CARD_CATALOG[oppPlayer.discard.at(-1)!] && (
                  <CardFace
                    card={CARD_CATALOG[oppPlayer.discard.at(-1)!]!}
                    width="100%"
                    density="micro"
                  />
                )}
                <span
                  style={{
                    position: "absolute",
                    bottom: 2,
                    right: 2,
                    backgroundColor: "rgba(27,42,74,0.86)",
                    color: "#fff",
                    fontSize: isMobile ? 9 : 10,
                    fontWeight: 800,
                    padding: "0 4px",
                    borderRadius: 5,
                  }}
                >
                  {oppPlayer.discard.length}
                </span>
              </button>
            </div>

            {/* Opponent Bench + Active stacked in center */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: isMobile ? 6 : 4,
                minWidth: 0,
              }}
            >
              {oppPlayer.bench.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: isMobile ? 4 : 8,
                  }}
                >
                  {oppPlayer.bench.map((mon, idx) => {
                    if ("faceDown" in mon) return null;
                    const entry = CARD_CATALOG[mon.print];
                    if (!entry) return null;
                    return (
                      <CardFace
                        key={`ob-${idx}`}
                        card={entry}
                        width={benchW}
                        density={isMobile ? "micro" : "compact"}
                        hud={buildHudFromProjectedEntity(mon, isMobile)}
                        onClick={() => {
                          setSelected({
                            kind: "field",
                            owner: "opp",
                            slot: idx + 1,
                            printId: mon.print,
                          });
                          if (isMobile) setMobileSheetOpen(true);
                        }}
                      />
                    );
                  })}
                </div>
              )}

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
                          if (isMobile) setMobileSheetOpen(true);
                        }
                      }}
                    />
                  </div>
                )}
            </div>

            {/* Opponent 2x3 Prizes (right flank) */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, auto)",
                gap: isMobile ? 2 : 4,
                justifyContent: "end",
              }}
            >
              {oppPlayer.prizes.map((has, idx) => (
                <div key={idx} style={{ width: prizeW, aspectRatio: "1 / 1.3967" }}>
                  {has && <CardBackSvg backId={account.cosmetics.cardBackId} width={prizeW} />}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Center Seam + Stadium Slot */}
        <div
          style={{
            height: 2,
            backgroundColor: playmat.dividerColor,
            position: "relative",
            zIndex: 12,
          }}
        >
          {view.stadium && CARD_CATALOG[view.stadium.print] && (
            <button
              type="button"
              onClick={() => setZoomCard(CARD_CATALOG[view.stadium!.print]!)}
              style={{
                position: "absolute",
                left: isMobile ? 10 : 20,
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
        </div>

        {/* Player Half */}
        <div
          onDragOver={(e) => {
            if (draggedHandRef && directHandAction) e.preventDefault();
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (draggedHandRef && directHandAction) {
              fireAction(directHandAction);
            }
            setDraggedHandRef(null);
          }}
          style={{
            flex: isMobile ? "1 1 59%" : "1 1 60%",
            minHeight: 0,
            background: playmat.playerGradient,
            color: playmat.textColor,
            padding: isMobile ? "6px 10px 8px" : "4px 18px 6px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            position: "relative",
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

          {/* Player Field: 3-column flanks */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: "grid",
              gridTemplateColumns: isMobile ? "auto 1fr auto" : "104px 1fr 156px",
              alignItems: "center",
              gap: isMobile ? 6 : 10,
            }}
          >
            {/* Player 2x3 Prizes (left flank) */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, auto)",
                gap: isMobile ? 2 : 4,
              }}
            >
              {selfPlayer.prizes.map((has, idx) => (
                <div key={idx} style={{ width: prizeW, aspectRatio: "1 / 1.3967" }}>
                  {has && <CardBackSvg backId={account.cosmetics.cardBackId} width={prizeW} />}
                </div>
              ))}
            </div>

            {/* Player Active + Bench stacked in center */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: isMobile ? 6 : 4,
                minWidth: 0,
              }}
            >
              {selfActiveEntity && CARD_CATALOG[selfActiveEntity.print] && (
                <div
                  className={attackAnim === "self" ? "opd-lunge-up" : ""}
                  onDragOver={(e) => {
                    if (validFieldTargets.has(0)) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const act = validFieldTargets.get(0);
                    if (act) fireAction(act);
                    setDraggedHandRef(null);
                  }}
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

              {selfPlayer.bench.length > 0 && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: isMobile ? 4 : 8,
                  }}
                >
                  {selfPlayer.bench.map((mon, idx) => {
                    if ("faceDown" in mon) return null;
                    const entry = CARD_CATALOG[mon.print];
                    if (!entry) return null;
                    const targetSlot = idx + 1;
                    return (
                      <div
                        key={`sb-${idx}`}
                        onDragOver={(e) => {
                          if (validFieldTargets.has(targetSlot)) e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const act = validFieldTargets.get(targetSlot);
                          if (act) fireAction(act);
                          setDraggedHandRef(null);
                        }}
                      >
                        <CardFace
                          card={entry}
                          width={benchW}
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
                </div>
              )}
            </div>

            {/* Player Discard & Deck (right flank) */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                gap: 6,
              }}
            >
              <button
                type="button"
                aria-label="查看我方弃牌堆"
                data-testid="self-discard-btn"
                onClick={() =>
                  setDiscardModal({ title: `${selfName} 弃牌堆`, prints: selfPlayer.discard })
                }
                style={{
                  position: "relative",
                  width: pileW,
                  aspectRatio: "1 / 1.3967",
                  borderRadius: 6,
                  border: "1.5px dashed rgba(27,42,74,0.28)",
                  backgroundColor: "rgba(255,255,255,0.28)",
                  padding: 0,
                  cursor: "pointer",
                  overflow: "hidden",
                }}
              >
                {selfPlayer.discard.length > 0 && CARD_CATALOG[selfPlayer.discard.at(-1)!] && (
                  <CardFace
                    card={CARD_CATALOG[selfPlayer.discard.at(-1)!]!}
                    width="100%"
                    density="micro"
                  />
                )}
                <span
                  style={{
                    position: "absolute",
                    bottom: 2,
                    right: 2,
                    backgroundColor: "rgba(27,42,74,0.86)",
                    color: "#fff",
                    fontSize: isMobile ? 9 : 10,
                    fontWeight: 800,
                    padding: "0 4px",
                    borderRadius: 5,
                  }}
                >
                  {selfPlayer.discard.length}
                </span>
              </button>
              <div style={{ position: "relative", width: pileW }}>
                <CardBackSvg backId={account.cosmetics.cardBackId} width={pileW} />
                <span
                  style={{
                    position: "absolute",
                    bottom: 2,
                    right: 2,
                    backgroundColor: "rgba(27,42,74,0.86)",
                    color: "#fff",
                    fontSize: isMobile ? 9 : 10,
                    fontWeight: 800,
                    padding: "0 4px",
                    borderRadius: 5,
                  }}
                >
                  {selfPlayer.deck}
                </span>
              </div>
            </div>
          </div>

          {/* Player Fan Hand (flex-start scroll container + auto-margin inner row so first & last cards never clip!) */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              flexShrink: 0,
              position: "relative",
              zIndex: 20,
            }}
          >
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
                  gap: isMobile ? 4 : 6,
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
                  : selfPlayer.hand.map((item, idx, arr) => {
                      const card = CARD_CATALOG[item.print];
                      if (!card) return null;
                      const isPlayable = playableHandRefs.has(item.ref);
                      const isSelected = selected?.kind === "hand" && selected.ref === item.ref;
                      const center = (arr.length - 1) / 2;
                      const angle = Math.max(-10, Math.min(10, (idx - center) * 2.2));
                      return (
                        <div
                          key={item.ref}
                          data-testid={`hand-card-slot-${idx}`}
                          draggable={isPlayable}
                          onDragStart={() => {
                            setDraggedHandRef(item.ref);
                            setSelected({ kind: "hand", ref: item.ref, printId: item.print });
                          }}
                          onDragEnd={() => setDraggedHandRef(null)}
                          onTouchStart={(e) => {
                            const t = e.touches[0];
                            if (t) handSwipeStart.current = { x: t.clientX, y: t.clientY };
                          }}
                          onTouchCancel={() => {
                            handSwipeStart.current = null;
                          }}
                          onTouchEnd={(e) => {
                            const start = handSwipeStart.current;
                            const end = e.changedTouches[0];
                            if (start && end && isPlayable) {
                              const dx = end.clientX - start.x;
                              const dy = end.clientY - start.y;
                              const threshold = Math.round(48 / account.settings.dragSensitivity);
                              if (-dy > threshold && -dy > Math.abs(dx) * 1.4) {
                                const direct = legalActions.find(
                                  (a) =>
                                    (a.kind === "play" && a.card === item.ref) ||
                                    (a.kind === "stadium" && a.card === item.ref) ||
                                    (a.kind === "trainer" &&
                                      a.cards.length === 1 &&
                                      a.cards[0] === item.ref),
                                );
                                if (direct) fireAction(direct);
                                else handleSelectHandCard(item.ref, item.print);
                              }
                            }
                            handSwipeStart.current = null;
                          }}
                          style={{
                            flexShrink: 0,
                            transform: isSelected
                              ? "translateY(-12px) scale(1.05)"
                              : `rotate(${angle}deg)`,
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

            {/* Bottom Self Strip */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                position: "relative",
                zIndex: 25,
                flexShrink: 0,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <TrainerAvatar
                  attribute={seat === "A" ? account.avatar : "psychic"}
                  size={isMobile ? 32 : 36}
                  activeTurn={view.current === seat}
                />
                <span style={{ fontSize: isMobile ? 12.5 : 13.5, fontWeight: 900 }}>
                  {selfName}
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                {isMobile && (
                  <button
                    type="button"
                    data-testid="mobile-battle-drawer-btn"
                    onClick={() => setMobileSheetOpen(true)}
                    style={{
                      border: "none",
                      borderRadius: 10,
                      padding: "7px 11px",
                      backgroundColor: "rgba(27,42,74,0.86)",
                      color: "#ffffff",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    {isSpectator ? "牌面与日志" : "操作与日志"}
                  </button>
                )}

                {!isSpectator && (
                  <button
                    type="button"
                    data-testid="pass-turn-btn"
                    disabled={!passAction}
                    onClick={() => passAction && fireAction(passAction)}
                    style={{
                      border: "none",
                      borderRadius: 11,
                      padding: isMobile ? "7px 14px" : "8px 18px",
                      backgroundColor: passAction ? "var(--yellow)" : "rgba(27,42,74,0.28)",
                      color: passAction ? "var(--navy)" : "rgba(27,42,74,0.55)",
                      fontSize: 13,
                      fontWeight: 900,
                      cursor: passAction ? "pointer" : "not-allowed",
                    }}
                  >
                    {describeActionKind("pass")}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Right Sidebar */}
      {!isMobile && (
        <aside
          data-testid="battle-right-sidebar"
          style={{
            width: 300,
            flexShrink: 0,
            backgroundColor: "var(--surface)",
            borderLeft: "1px solid var(--line)",
            display: "flex",
            flexDirection: "column",
            height: "100vh",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              borderBottom: "1px solid var(--line)",
            }}
          >
            {(
              [
                { id: "detail", label: "卡牌与操作" },
                { id: "log", label: `战报 (${activeMatch.logs.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSidebarTab(t.id)}
                style={{
                  border: "none",
                  borderBottom:
                    sidebarTab === t.id ? "2.5px solid var(--navy)" : "2.5px solid transparent",
                  backgroundColor: "transparent",
                  padding: "12px 8px",
                  fontSize: 13,
                  fontWeight: 800,
                  color: sidebarTab === t.id ? "var(--navy)" : "var(--ink2)",
                  cursor: "pointer",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div style={{ flex: 1, overflowY: "auto", padding: 14 }}>
            {sidebarTab === "detail" ? (
              renderDetailPanel()
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {[...activeMatch.logs].reverse().map((log) => (
                  <div
                    key={log.id}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 10,
                      backgroundColor: "var(--surface2)",
                      fontSize: 12,
                      lineHeight: 1.4,
                    }}
                  >
                    <span style={{ fontWeight: 800, color: "var(--blue)", marginRight: 6 }}>
                      T{log.turn}
                    </span>
                    {log.text}
                  </div>
                ))}
              </div>
            )}
          </div>

          {!isSpectator && (
            <div
              style={{ padding: 12, borderTop: "1px solid var(--line)", display: "flex", gap: 8 }}
            >
              <button
                type="button"
                data-testid="concede-btn"
                onClick={concedeMatch}
                style={{
                  flex: 1,
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: "8px 10px",
                  backgroundColor: "var(--surface2)",
                  color: "var(--coral-d)",
                  fontSize: 12.5,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                结束并结算
              </button>
            </div>
          )}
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
                    onClick={concedeMatch}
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
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {[...activeMatch.logs].reverse().map((log) => (
                    <div
                      key={log.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 10,
                        backgroundColor: "var(--surface2)",
                        fontSize: 12,
                      }}
                    >
                      <strong style={{ color: "var(--blue)", marginRight: 6 }}>T{log.turn}</strong>
                      {log.text}
                    </div>
                  ))}
                </div>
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
      {discardModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={discardModal.title}
          onClick={() => setDiscardModal(null)}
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
                {discardModal.title} ({discardModal.prints.length})
              </h3>
              <button
                type="button"
                aria-label="关闭弃牌堆"
                onClick={() => setDiscardModal(null)}
                style={{ border: "none", background: "none", cursor: "pointer" }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            {discardModal.prints.length === 0 ? (
              <p style={{ color: "var(--ink2)", fontSize: 13 }}>当前弃牌堆为空。</p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(5, 1fr)",
                  gap: 10,
                }}
              >
                {discardModal.prints.map((pid, idx) => {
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

      {/* Live Engine Prompt Modals (never shown to spectators or when paused on unresolved ruling) */}
      {!controlsLocked && (
        <BattlePromptModals
          seat={seat}
          envelope={env}
          cardBackId={account.cosmetics.cardBackId}
          isMobile={isMobile}
          onSubmitDecision={(dec) => void dispatchBattleDecision(seat, dec)}
        />
      )}
    </div>
  );
}
