import { useEffect, useMemo, useState } from "react";
import { CARD_CATALOG } from "@open-poke-dojo/cards";
import {
  CardBackSvg,
  CardFace,
  CoinSvg,
  getPlaymatTheme,
  TrainerAvatar,
  UiIcon,
} from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { formatClock, useBattleTimers } from "../hooks/useBattleTimers";

export function PreMatchScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const activeMatch = useDojoStore((s) => s.activeMatch);
  const matchError = useDojoStore((s) => s.matchError);
  const pausedReason = useDojoStore((s) => s.pausedReason);
  const setRoute = useDojoStore((s) => s.setRoute);
  const setActiveSeat = useDojoStore((s) => s.setActiveSeat);
  const dispatchBattleDecision = useDojoStore((s) => s.dispatchBattleDecision);
  const stepAiTurn = useDojoStore((s) => s.stepAiTurn);
  const retryAiTurn = useDojoStore((s) => s.retryAiTurn);
  const concedeMatch = useDojoStore((s) => s.concedeMatch);
  const exitSpectate = useDojoStore((s) => s.exitSpectate);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);

  const [coinSpinning, setCoinSpinning] = useState(true);
  const [selectedActiveRef, setSelectedActiveRef] = useState<string>("");
  const [selectedBenchRefs, setSelectedBenchRefs] = useState<string[]>([]);
  const [bonusCount, setBonusCount] = useState<number>(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setCoinSpinning(false), 950);
    return () => window.clearTimeout(timer);
  }, []);

  // Automatically advance local AI seat during prematch (remote AI runs on server)
  useEffect(() => {
    if (
      !activeMatch ||
      activeMatch.isRemote ||
      activeMatch.mode === "solo_mirror" ||
      activeMatch.aiError
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void stepAiTurn();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [activeMatch, stepAiTurn]);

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

  if (!activeMatch || !env) {
    return (
      <div style={{ padding: 32, textAlign: "center" }}>
        <p>当前没有进行中的赛前准备。</p>
        <button type="button" onClick={() => setRoute("play")}>
          返回对战大厅
        </button>
      </div>
    );
  }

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

  return (
    <div
      data-testid="prematch-screen"
      style={{
        minHeight: "100vh",
        width: "100%",
        background: `linear-gradient(180deg, #1b2a4a 0%, #243b68 100%)`,
        color: "#ffffff",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Compact Top Bar */}
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: isMobile ? "10px 12px" : "12px 24px",
          backgroundColor: "rgba(15, 25, 45, 0.52)",
          borderBottom: "1px solid rgba(255,255,255,0.12)",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          {isSpectator ? (
            <button
              type="button"
              data-testid="exit-spectate-btn"
              onClick={exitSpectate}
              style={{
                border: "1px solid rgba(255,255,255,0.28)",
                borderRadius: 9,
                padding: "5px 10px",
                backgroundColor: "rgba(255,255,255,0.12)",
                color: "#ffffff",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              退出观战
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setRoute("home")}
              aria-label="暂离回到主页"
              style={{
                border: "1px solid rgba(255,255,255,0.22)",
                borderRadius: 9,
                padding: "5px 10px",
                backgroundColor: "rgba(255,255,255,0.08)",
                color: "#ffffff",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              暂离
            </button>
          )}
          <span
            style={{
              fontSize: isMobile ? 13 : 15,
              fontWeight: 800,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            赛前准备 · {view.window}
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {timers && (
            <span
              data-testid="battle-timers"
              style={{
                fontSize: 11.5,
                fontWeight: 800,
                padding: "4px 10px",
                borderRadius: 999,
                backgroundColor: "rgba(255,255,255,0.14)",
                color: "#ffffff",
                whiteSpace: "nowrap",
              }}
            >
              A {formatClock(timers.A)} · B {formatClock(timers.B)}
            </span>
          )}
          {activeMatch.mode === "solo_mirror" && !activeMatch.isRemote && (
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {(["A", "B"] as const).map((s) => {
                const pending = s === seat ? Boolean(prompt) : activeMatch.otherSeatPending;
                return (
                  <button
                    key={s}
                    type="button"
                    data-testid={`prematch-seat-${s}`}
                    onClick={() => setActiveSeat(s)}
                    style={{
                      border:
                        seat === s ? "2px solid var(--yellow)" : "1px solid rgba(255,255,255,0.22)",
                      borderRadius: 9,
                      padding: "4px 10px",
                      backgroundColor:
                        seat === s ? "rgba(255,201,60,0.2)" : "rgba(255,255,255,0.08)",
                      color: "#ffffff",
                      fontSize: 12,
                      fontWeight: 800,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    {s === "A" ? "我方 A" : "对手 B"}
                    {pending && (
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: 999,
                          backgroundColor: "var(--mint)",
                        }}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* Main Pre-Match Stage */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: isMobile ? 14 : 24,
          gap: 16,
          background: playmat.playerGradient,
          color: playmat.textColor,
        }}
      >
        {/* Spectator Mode Banner */}
        {isSpectator && (
          <div
            data-testid="spectator-banner"
            style={{
              width: "min(94vw, 600px)",
              backgroundColor: "rgba(27,42,74,0.92)",
              color: "#ffffff",
              borderRadius: 14,
              padding: "10px 16px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              fontSize: 13,
              fontWeight: 800,
            }}
          >
            <span>观战模式 · 公开视角（仅展示双方公开场上状态）</span>
            {activeMatch.roomCode && (
              <span style={{ color: "var(--yellow)" }}>房号 {activeMatch.roomCode}</span>
            )}
          </div>
        )}

        {/* Unresolved Ruling Safe Pause Notice */}
        {pausedReason && (
          <div
            role="status"
            data-testid="battle-paused-banner"
            style={{
              width: "min(94vw, 600px)",
              backgroundColor: "#fffbeb",
              border: "1.5px solid var(--yellow-d)",
              color: "var(--navy)",
              borderRadius: 14,
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: 800,
            }}
          >
            {pausedReason}
          </div>
        )}

        {/* AI / Engine Error Recovery Banner */}
        {(activeMatch.aiError || matchError) && (
          <div
            role="alert"
            data-testid="prematch-error-banner"
            style={{
              width: "min(94vw, 600px)",
              backgroundColor: "#fff1f2",
              border: "1.5px solid var(--coral)",
              color: "var(--coral-d)",
              borderRadius: 14,
              padding: "10px 14px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              {activeMatch.aiError ?? matchError}
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              {activeMatch.aiError && (
                <button
                  type="button"
                  onClick={retryAiTurn}
                  style={{
                    border: "none",
                    borderRadius: 9,
                    padding: "6px 12px",
                    backgroundColor: "var(--navy)",
                    color: "#ffffff",
                    fontSize: 12,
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
                  borderRadius: 9,
                  padding: "6px 12px",
                  backgroundColor: "#ffffff",
                  color: "var(--coral-d)",
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                结束对局
              </button>
            </div>
          </div>
        )}

        {/* Mulligan Notice if any occurred */}
        {view.mulligans.length > 0 && (
          <div
            style={{
              backgroundColor: "rgba(27,42,74,0.88)",
              color: "#ffffff",
              padding: "8px 14px",
              borderRadius: 12,
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            本局触发 {view.mulligans.length} 次起手无基础宝可梦重抽（Mulligan），已展示手牌并重洗
          </div>
        )}

        {/* S0: Rock-Paper-Scissors (Granular Official Rules) */}
        {prompt?.kind === "rps" && (
          <div
            data-testid="prematch-rps-panel"
            style={{
              width: "min(94vw, 460px)",
              backgroundColor: "rgba(255,255,255,0.95)",
              color: "var(--navy)",
              borderRadius: 24,
              padding: isMobile ? 20 : 28,
              textAlign: "center",
              boxShadow: "0 20px 50px rgba(27,42,74,0.22)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
              <CoinSvg coinId={account.cosmetics.coinId} size={76} spinning={coinSpinning} />
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--blue)" }}>
              赛前猜拳决定先后攻优先权
            </div>
            <h2 style={{ margin: "6px 0 6px", fontSize: 21, fontWeight: 900 }}>
              {selfName} 请出拳
            </h2>
            {view.signs.length > 0 && (
              <p
                style={{
                  margin: "0 0 12px",
                  fontSize: 12.5,
                  color: "var(--coral-d)",
                  fontWeight: 700,
                }}
              >
                第 {view.signs.length} 轮平局，请重新出拳
              </p>
            )}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 10,
                marginTop: 14,
              }}
            >
              {(
                [
                  { id: "rock", label: "石头" },
                  { id: "paper", label: "布" },
                  { id: "scissors", label: "剪刀" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`rps-${item.id}-btn`}
                  onClick={() => void dispatchBattleDecision(seat, { kind: "rps", sign: item.id })}
                  style={{
                    border: "1.5px solid var(--line)",
                    borderRadius: 14,
                    padding: "14px 10px",
                    backgroundColor: "var(--surface)",
                    color: "var(--navy)",
                    fontSize: 15,
                    fontWeight: 900,
                    cursor: "pointer",
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* S1: Coin Flip & First/Second Order Selection */}
        {prompt?.kind === "order" && (
          <div
            data-testid="prematch-order-panel"
            style={{
              width: "min(94vw, 460px)",
              backgroundColor: "rgba(255,255,255,0.95)",
              color: "var(--navy)",
              borderRadius: 24,
              padding: isMobile ? 20 : 28,
              textAlign: "center",
              boxShadow: "0 20px 50px rgba(27,42,74,0.22)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
              <CoinSvg coinId={account.cosmetics.coinId} size={86} spinning={coinSpinning} />
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--blue)" }}>
              掷硬币决定先后攻优先权
            </div>
            <h2 style={{ margin: "6px 0 6px", fontSize: 21, fontWeight: 900 }}>
              {selfName} 赢得先选权
            </h2>
            <p style={{ margin: "0 0 20px", fontSize: 13, color: "var(--ink2)" }}>
              先攻首回合不能使用支援者与招式攻击；后攻可立即使用支援者并展开攻势。
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <button
                type="button"
                data-testid="choose-first-btn"
                onClick={() => dispatchBattleDecision(seat, { kind: "order", choice: "first" })}
                style={{
                  border: "none",
                  borderRadius: 14,
                  padding: "13px 16px",
                  backgroundColor: "var(--navy)",
                  color: "#ffffff",
                  fontSize: 15,
                  fontWeight: 900,
                  cursor: "pointer",
                }}
              >
                选择先攻
              </button>
              <button
                type="button"
                data-testid="choose-second-btn"
                onClick={() => dispatchBattleDecision(seat, { kind: "order", choice: "second" })}
                style={{
                  border: "none",
                  borderRadius: 14,
                  padding: "13px 16px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontSize: 15,
                  fontWeight: 900,
                  cursor: "pointer",
                }}
              >
                选择后攻
              </button>
            </div>
          </div>
        )}

        {/* S4: Opening 7-card Face-Down Active + Bench Placement */}
        {(prompt?.kind === "placement" || prompt?.kind === "supplement") && (
          <div
            data-testid="prematch-placement-panel"
            style={{
              width: "min(96vw, 880px)",
              backgroundColor: "rgba(255,255,255,0.92)",
              backdropFilter: "blur(10px)",
              color: "var(--navy)",
              borderRadius: 24,
              padding: isMobile ? 16 : 24,
              boxShadow: "0 18px 46px rgba(27,42,74,0.18)",
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <TrainerAvatar
                  attribute={seat === "A" ? account.avatar : "psychic"}
                  size={38}
                  activeTurn
                />
                <div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--blue)" }}>
                    {selfName} · {view.firstPlayer === seat ? "先攻" : "后攻"}
                  </div>
                  <h2 style={{ margin: 0, fontSize: isMobile ? 16 : 19, fontWeight: 900 }}>
                    {prompt.kind === "placement"
                      ? "选择 1 只基础宝可梦进入战斗场，并可选备战宝可梦"
                      : "可将补充抽到的基础宝可梦放置到备战区"}
                  </h2>
                </div>
              </div>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink2)" }}>
                对手 {oppName} 手牌 {oppPlayer.handCount} 张
              </div>
            </div>

            {/* Face-down Board Placement Preview */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 12,
                padding: isMobile ? 12 : 16,
                borderRadius: 16,
                background: playmat.surfaceTint,
                border: "1px dashed rgba(27,42,74,0.22)",
              }}
            >
              {prompt.kind === "placement" && (
                <div
                  style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}
                >
                  <div
                    style={{
                      width: isMobile ? 68 : 84,
                      aspectRatio: "1 / 1.3967",
                      borderRadius: 10,
                      border: selectedActiveRef
                        ? "2.5px solid var(--mint)"
                        : "2px dashed rgba(27,42,74,0.3)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: "rgba(255,255,255,0.45)",
                      overflow: "hidden",
                    }}
                  >
                    {selectedActiveRef ? (
                      <CardBackSvg backId={account.cosmetics.cardBackId} width="100%" highlighted />
                    ) : (
                      <span style={{ fontSize: 11, fontWeight: 800, color: "var(--ink2)" }}>
                        战斗场
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                {Array.from({ length: Math.min(5, Math.max(prompt.max, 1)) }).map((_, idx) => {
                  const ref = selectedBenchRefs[idx];
                  return (
                    <div
                      key={idx}
                      style={{
                        width: isMobile ? 48 : 62,
                        aspectRatio: "1 / 1.3967",
                        borderRadius: 8,
                        border: ref ? "2px solid var(--blue)" : "1.5px dashed rgba(27,42,74,0.22)",
                        backgroundColor: "rgba(255,255,255,0.35)",
                        overflow: "hidden",
                      }}
                    >
                      {ref && <CardBackSvg backId={account.cosmetics.cardBackId} width="100%" />}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 7-card Opening Hand */}
            <div
              data-testid="prematch-hand"
              style={{
                display: "flex",
                justifyContent: "center",
                flexWrap: "wrap",
                gap: isMobile ? 6 : 10,
              }}
            >
              {(selfPlayer.hand ?? []).map((cardItem) => {
                const entry = CARD_CATALOG[cardItem.print];
                if (!entry) return null;
                const isActivePick = selectedActiveRef === cardItem.ref;
                const isBenchPick = selectedBenchRefs.includes(cardItem.ref);
                const isLegal = legalActiveSet.has(cardItem.ref) || legalBenchSet.has(cardItem.ref);
                return (
                  <div
                    key={cardItem.ref}
                    style={{
                      position: "relative",
                      transform: isActivePick || isBenchPick ? "translateY(-8px)" : "none",
                      transition: "transform 0.18s ease",
                    }}
                  >
                    <CardFace
                      card={entry}
                      width={isMobile ? 72 : 100}
                      density={isMobile ? "compact" : "medium"}
                      playable={isLegal && !isActivePick && !isBenchPick}
                      selected={isActivePick || isBenchPick}
                      dimmed={!isLegal}
                      onClick={() =>
                        isLegal ? handleToggleHandCard(cardItem.ref) : setZoomCard(entry)
                      }
                    />
                    {isActivePick && (
                      <span
                        style={{
                          position: "absolute",
                          top: -8,
                          left: "50%",
                          transform: "translateX(-50%)",
                          backgroundColor: "var(--mint-d)",
                          color: "#ffffff",
                          fontSize: 10,
                          fontWeight: 800,
                          padding: "2px 7px",
                          borderRadius: 999,
                          whiteSpace: "nowrap",
                        }}
                      >
                        战斗场
                      </span>
                    )}
                    {isBenchPick && (
                      <span
                        style={{
                          position: "absolute",
                          top: -8,
                          left: "50%",
                          transform: "translateX(-50%)",
                          backgroundColor: "var(--blue)",
                          color: "#ffffff",
                          fontSize: 10,
                          fontWeight: 800,
                          padding: "2px 7px",
                          borderRadius: 999,
                          whiteSpace: "nowrap",
                        }}
                      >
                        备战区
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Confirm Placement Bar */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: 12.5, color: "var(--ink2)", fontWeight: 600 }}>
                {prompt.kind === "placement"
                  ? selectedActiveRef
                    ? `已选定战斗场，已选 ${selectedBenchRefs.length} 只备战宝可梦`
                    : "请点击金色高亮的基础宝可梦作为战斗宝可梦"
                  : `已选择 ${selectedBenchRefs.length} 只补充备战宝可梦`}
              </span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {prompt.kind === "placement" && prompt.canDecline && (
                  <button
                    type="button"
                    data-testid="decline-placement-btn"
                    onClick={() =>
                      void dispatchBattleDecision(seat, {
                        kind: "placement",
                        active: "",
                        bench: [],
                      })
                    }
                    style={{
                      border: "1.5px solid var(--coral)",
                      borderRadius: 13,
                      padding: "11px 16px",
                      backgroundColor: "#fff1f2",
                      color: "var(--coral-d)",
                      fontSize: 13.5,
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    放弃特许并重抽
                  </button>
                )}
                <button
                  type="button"
                  data-testid="confirm-placement-btn"
                  disabled={prompt.kind === "placement" && !canConfirmPlacement}
                  onClick={() => {
                    if (prompt.kind === "placement") {
                      void dispatchBattleDecision(seat, {
                        kind: "placement",
                        active: selectedActiveRef,
                        bench: selectedBenchRefs,
                      });
                    } else {
                      void dispatchBattleDecision(seat, {
                        kind: "supplement",
                        bench: selectedBenchRefs,
                      });
                    }
                  }}
                  style={{
                    border: "none",
                    borderRadius: 13,
                    padding: "11px 22px",
                    backgroundColor:
                      prompt.kind === "supplement" || canConfirmPlacement
                        ? "var(--yellow)"
                        : "var(--line)",
                    color:
                      prompt.kind === "supplement" || canConfirmPlacement
                        ? "var(--navy)"
                        : "var(--ink3)",
                    fontSize: 14,
                    fontWeight: 900,
                    cursor:
                      prompt.kind === "supplement" || canConfirmPlacement
                        ? "pointer"
                        : "not-allowed",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <UiIcon name="check" size={16} />
                  确认布阵
                </button>
              </div>
            </div>
          </div>
        )}

        {/* S5: Mulligan Bonus Draw Selection */}
        {prompt?.kind === "bonus" && (
          <div
            data-testid="prematch-bonus-panel"
            style={{
              width: "min(92vw, 440px)",
              backgroundColor: "rgba(255,255,255,0.95)",
              color: "var(--navy)",
              borderRadius: 22,
              padding: 24,
              textAlign: "center",
              boxShadow: "0 18px 46px rgba(27,42,74,0.18)",
            }}
          >
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900 }}>对手重抽奖励抽牌</h2>
            <p style={{ margin: "6px 0 16px", fontSize: 13, color: "var(--ink2)" }}>
              对手触发了 Mulligan，你最多可额外抽取 {prompt.max} 张牌。
            </p>
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: 8,
                flexWrap: "wrap",
                marginBottom: 18,
              }}
            >
              {Array.from({ length: prompt.max + 1 }).map((_, n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setBonusCount(n)}
                  style={{
                    minWidth: 44,
                    height: 44,
                    borderRadius: 12,
                    border: bonusCount === n ? "2.5px solid var(--navy)" : "1px solid var(--line)",
                    backgroundColor: bonusCount === n ? "var(--yellow)" : "var(--surface)",
                    color: "var(--navy)",
                    fontSize: 15,
                    fontWeight: 900,
                    cursor: "pointer",
                  }}
                >
                  {n}
                </button>
              ))}
            </div>
            <button
              type="button"
              data-testid="confirm-bonus-btn"
              onClick={() => dispatchBattleDecision(seat, { kind: "bonus", count: bonusCount })}
              style={{
                width: "100%",
                border: "none",
                borderRadius: 12,
                padding: "11px 16px",
                backgroundColor: "var(--navy)",
                color: "#ffffff",
                fontWeight: 800,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              确认抽取 {bonusCount} 张
            </button>
          </div>
        )}

        {/* Waiting for other seat */}
        {!prompt && (
          <div
            style={{
              backgroundColor: "rgba(255,255,255,0.92)",
              color: "var(--navy)",
              borderRadius: 20,
              padding: "20px 28px",
              textAlign: "center",
              boxShadow: "0 14px 36px rgba(27,42,74,0.16)",
            }}
          >
            <div style={{ fontSize: 15, fontWeight: 800 }}>
              {isSpectator
                ? "正在观战赛前准备，等待双方完成开局布阵..."
                : `等待 ${oppName} 完成赛前准备...`}
            </div>
            {!isSpectator && activeMatch.mode === "solo_mirror" && !activeMatch.isRemote && (
              <button
                type="button"
                data-testid="switch-to-pending-seat-btn"
                onClick={() => setActiveSeat(oppSeat)}
                style={{
                  marginTop: 12,
                  border: "none",
                  borderRadius: 11,
                  padding: "9px 16px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                切换至 {oppName} 进行操作
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
