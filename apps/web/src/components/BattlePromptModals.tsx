import { useEffect, useRef, useState } from "react";
import type { Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { CardBackSvg, CardFace, EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import { useBattleSession } from "../services/battleSession";
import { buildHudFromProjectedEntity, type BattleCatalog } from "../utils/battleHud";
import {
  canPeekBoard,
  describePeekSummary,
  isBoardDirectPrompt,
  resolvePromptTarget,
} from "./battle/battleTypes";

export interface BattlePromptModalsProps {
  seat: SeatId;
  envelope: BattleViewEnvelope;
  cardBackId: string;
  isMobile: boolean;
  /** When true (live BattleScreen), board-direct prompts render on the board with zero scrim. */
  boardDirectHandled?: boolean;
  onTogglePeek?: (() => void) | undefined;
  onPeekSummaryChange?: ((summary: string) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

const REASON_LABELS: Record<string, string> = {
  copy_attack: "选择对手战斗宝可梦拥有的一个招式",
  damage_target: "选择承受招式伤害的宝可梦",
  counter_source: "选择移出伤害指示物的宝可梦",
  counter_target: "选择接收伤害指示物的宝可梦",
  counter_count: "选择移动的伤害指示物数量",
  borrow: "查看对手手牌并决定是否借用效果",
  reroll: "决定是否采纳当前硬币投掷结果或重掷",
  trigger: "选择要优先结算的触发效果",
  check: "结算训练家检查判定",
};

function selectionLabels(p: PlayerPrompt) {
  if (p.zone === "discard") {
    if (p.filterDesc === "bench_from_discard")
      return { title: "弃牌区选择", confirm: "放入备战区" };
    if (p.filterDesc === "recover_deck") return { title: "弃牌区回收", confirm: "洗回牌库" };
    if (p.filterDesc === "recover_hand") return { title: "弃牌区回收", confirm: "回收到手牌" };
    return { title: "弃牌区选择", confirm: "确认选择" };
  }
  if (p.filterDesc === "evolve_bench")
    return { title: "选择要进化的备战宝可梦", confirm: "确认目标" };
  if (p.filterDesc === "evolve_from_deck" && p.targetBench !== undefined)
    return { title: `备战 ${p.targetBench + 1} · 选择进化卡`, confirm: "确认选择" };
  if (p.filterDesc === "look_top") return { title: "查看牌库顶", confirm: "加入手牌" };
  return { title: "检索卡牌", confirm: "确认检索" };
}

function resolveTargetLabel(
  catalog: BattleCatalog,
  targetRef: string,
  seat: SeatId,
  envelope: BattleViewEnvelope,
  forceOpponentBench = false,
): string {
  return (
    resolvePromptTarget(catalog, targetRef, seat, envelope, forceOpponentBench)?.label ?? targetRef
  );
}

export function BattlePromptModals({
  seat,
  envelope,
  cardBackId,
  isMobile,
  boardDirectHandled = false,
  onTogglePeek,
  onPeekSummaryChange,
  onSubmitDecision,
}: BattlePromptModalsProps) {
  const { catalog, setZoomCard } = useBattleSession();
  const prompt: PlayerPrompt | null = envelope.prompt;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedStrings, setSelectedStrings] = useState<string[]>([]);
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [allocations, setAllocations] = useState<number[]>([]);
  const [orderedOptions, setOrderedOptions] = useState<number[]>([]);

  useEffect(() => {
    setSearch("");
    setCategory("all");
    setSelectedStrings([]);
    setSelectedNumbers([]);
    if (prompt?.kind === "allocate_counters") {
      setAllocations(prompt.options.map(() => 0));
    } else {
      setAllocations([]);
    }
    if (prompt?.kind === "choose_order") {
      setOrderedOptions(prompt.options.map(Number));
    } else {
      setOrderedOptions([]);
    }
  }, [prompt?.generation, prompt?.kind, prompt?.options]);

  // Focus mandatory prompt dialog on appearance; mandatory engine prompts never dismiss on Escape.
  useEffect(() => {
    if (prompt && prompt.seat === seat && !(boardDirectHandled && isBoardDirectPrompt(prompt))) {
      dialogRef.current?.focus();
    }
  }, [prompt, seat, boardDirectHandled]);

  const currentSelectedCount =
    prompt?.kind === "select_cards"
      ? selectedStrings.length
      : prompt?.kind === "prize" || prompt?.kind === "overflow"
        ? selectedNumbers.length
        : 0;

  useEffect(() => {
    if (!onPeekSummaryChange || !prompt || prompt.seat !== seat) return;
    if (boardDirectHandled && isBoardDirectPrompt(prompt)) return;
    onPeekSummaryChange(describePeekSummary(prompt, currentSelectedCount, catalog, envelope));
  }, [
    onPeekSummaryChange,
    prompt,
    seat,
    boardDirectHandled,
    currentSelectedCount,
    catalog,
    envelope,
  ]);

  if (!prompt || prompt.seat !== seat) return null;
  if (boardDirectHandled && isBoardDirectPrompt(prompt)) return null;

  const selfPlayer = envelope.view.players[seat];
  const showPeekBtn = canPeekBoard(prompt, null, false);
  const peekBtn = showPeekBtn ? (
    <button
      type="button"
      className="peek-toggle"
      data-testid="peek-board"
      title="查看战场 (Tab)"
      onClick={() => onTogglePeek?.()}
    >
      <UiIcon name="eye" size={13} />
      <span>看场</span>
      {!isMobile && <kbd>Tab</kbd>}
    </button>
  ) : null;

  // 1. Prize Picker: fixed 2x3 6-slot grid with shimmering golden card backs
  if (prompt.kind === "prize") {
    const exact = prompt.exact ?? 1;
    const legalSlots = new Set(prompt.options.map(Number));
    const toggleSlot = (slot: number) => {
      if (!legalSlots.has(slot)) return;
      if (exact === 1) {
        onSubmitDecision({ kind: "prize", slots: [slot] });
        return;
      }
      setSelectedNumbers((prev) =>
        prev.includes(slot)
          ? prev.filter((n) => n !== slot)
          : prev.length < exact
            ? [...prev, slot]
            : prev,
      );
    };

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="选择奖赏卡"
        data-testid="prize-picker-modal"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 85,
          backgroundColor: "rgba(15, 25, 45, 0.7)",
          backdropFilter: "blur(6px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          style={{
            width: "min(92vw, 400px)",
            backgroundColor: "var(--surface)",
            borderRadius: 22,
            padding: 22,
            textAlign: "center",
            outline: "none",
          }}
        >
          <div className="prompt-modal-hd center">
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
              翻开奖赏卡（需选择 {exact} 张）
            </h3>
            {peekBtn}
          </div>
          <p style={{ margin: "6px 0 16px", fontSize: 12.5, color: "var(--ink2)" }}>
            点击闪烁金光的奖赏卡槽位收入手牌
          </p>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 12,
              maxWidth: 260,
              margin: "0 auto",
            }}
          >
            {selfPlayer.prizes.map((hasCard, slot) => {
              const selectable = hasCard && legalSlots.has(slot);
              const picked = selectedNumbers.includes(slot);
              return (
                <button
                  key={slot}
                  type="button"
                  data-testid={`prize-slot-btn-${slot}`}
                  disabled={!selectable}
                  onClick={() => toggleSlot(slot)}
                  style={{
                    border: picked ? "2.5px solid var(--blue)" : "none",
                    borderRadius: 10,
                    padding: 2,
                    background: "none",
                    cursor: selectable ? "pointer" : "default",
                    opacity: hasCard ? 1 : 0.16,
                  }}
                >
                  {hasCard ? (
                    <CardBackSvg backId={cardBackId} width="100%" highlighted={selectable} />
                  ) : (
                    <div
                      style={{
                        width: "100%",
                        aspectRatio: "1 / 1.3967",
                        borderRadius: 8,
                        border: "1.5px dashed var(--line)",
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>
          {exact > 1 && (
            <button
              type="button"
              data-testid="confirm-prize-btn"
              disabled={selectedNumbers.length !== exact}
              onClick={() => onSubmitDecision({ kind: "prize", slots: selectedNumbers })}
              style={{
                marginTop: 18,
                width: "100%",
                border: "none",
                borderRadius: 12,
                padding: "11px 16px",
                backgroundColor: selectedNumbers.length === exact ? "var(--yellow)" : "var(--line)",
                color: selectedNumbers.length === exact ? "var(--navy)" : "var(--ink3)",
                fontWeight: 900,
                cursor: selectedNumbers.length === exact ? "pointer" : "not-allowed",
              }}
            >
              确认收入 {selectedNumbers.length} / {exact} 张
            </button>
          )}
        </div>
      </div>
    );
  }

  // 2. Fallback Promote modal (standalone only; live board handles promote directly with full HUD)
  if (prompt.kind === "promote") {
    const legalBench = new Set(prompt.options.map(Number));
    const toolsSuppressed = Boolean(envelope.view.stadium?.toolsSuppressed);
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="选择备战宝可梦上场"
        data-testid="promote-modal"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 85,
          backgroundColor: "rgba(15, 25, 45, 0.66)",
          backdropFilter: "blur(6px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          style={{
            width: "min(94vw, 560px)",
            backgroundColor: "var(--surface)",
            borderRadius: 22,
            padding: 20,
            outline: "none",
          }}
        >
          <h3 style={{ margin: "0 0 14px", fontSize: 17, fontWeight: 900, textAlign: "center" }}>
            选择 1 只备战宝可梦推上战斗场
          </h3>
          <div style={{ display: "flex", justifyContent: "center", flexWrap: "wrap", gap: 12 }}>
            {selfPlayer.bench.map((mon, idx) => {
              if ("faceDown" in mon || !legalBench.has(idx)) return null;
              const entry = catalog[mon.print];
              if (!entry) return null;
              return (
                <CardFace
                  key={idx}
                  card={entry}
                  width={isMobile ? 84 : 112}
                  density="compact"
                  validTarget
                  hud={buildHudFromProjectedEntity(catalog, mon, false, toolsSuppressed)}
                  onClick={() => onSubmitDecision({ kind: "promote", bench: idx })}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 3. Select Cards: Hand tray | Compact look_top showcase strip | Full Deck / Discard search
  if (prompt.kind === "select_cards") {
    const minReq = prompt.exact ?? prompt.min ?? 0;
    const maxAllowed = prompt.exact ?? prompt.max;
    const isHandTray = prompt.zone === "hand";

    const toggleRef = (ref: string) => {
      setSelectedStrings((prev) =>
        prev.includes(ref)
          ? prev.filter((x) => x !== ref)
          : prev.length < maxAllowed
            ? [...prev, ref]
            : prev,
      );
    };

    const validCount = selectedStrings.length >= minReq && selectedStrings.length <= maxAllowed;

    if (isHandTray) {
      const hand = selfPlayer.hand ?? [];
      const legalSet = new Set(prompt.options.map(String));
      return (
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="false"
          aria-label="选择手牌"
          data-testid="hand-discard-tray"
          style={{
            position: "fixed",
            left: 0,
            right: 0,
            bottom: 0,
            maxHeight: "min(48vh, 340px)",
            zIndex: 82,
            backgroundColor: "rgba(27, 42, 74, 0.94)",
            backdropFilter: "blur(10px)",
            color: "#ffffff",
            borderRadius: "20px 20px 0 0",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            boxShadow: "0 -14px 40px rgba(15,25,45,0.42)",
            outline: "none",
          }}
        >
          <div
            style={{
              padding: isMobile ? "10px 14px" : "12px 22px",
              borderBottom: "1px solid rgba(255,255,255,0.14)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexShrink: 0,
            }}
          >
            <div style={{ fontSize: 13.5, fontWeight: 800 }}>
              请选择手牌（已选 {selectedStrings.length} / {maxAllowed}）
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {peekBtn}
              <button
                type="button"
                data-testid="hand-tray-confirm-btn"
                disabled={!validCount}
                onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
                style={{
                  border: "none",
                  borderRadius: 10,
                  padding: "7px 16px",
                  backgroundColor: validCount ? "var(--yellow)" : "rgba(255,255,255,0.2)",
                  color: validCount ? "var(--navy)" : "rgba(255,255,255,0.5)",
                  fontWeight: 900,
                  fontSize: 13,
                  cursor: validCount ? "pointer" : "not-allowed",
                }}
              >
                确认选择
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
              {hand.map((item) => {
                const card = catalog[item.print];
                if (!card) return null;
                const legal = legalSet.has(item.ref);
                const picked = selectedStrings.includes(item.ref);
                return (
                  <div
                    key={item.ref}
                    style={{ position: "relative", width: isMobile ? "100%" : 102, flexShrink: 0 }}
                  >
                    <CardFace
                      card={card}
                      width="100%"
                      density="compact"
                      selected={picked}
                      dimmed={!legal}
                      onClick={legal ? () => toggleRef(item.ref) : () => setZoomCard?.(card)}
                    />
                    {legal && (
                      <button
                        type="button"
                        className="pzoom"
                        aria-label={`放大查看 ${card.name}`}
                        data-testid={`search-zoom-${item.ref}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomCard?.(card);
                        }}
                      >
                        <UiIcon name="search" size={12} strokeWidth={2.4} />
                      </button>
                    )}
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
                        已选
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    // Resolve non-hand zone cards strictly from candidates OR observer's own visible zone.
    const candidates: { searchRef: string; print: number | null; fallbackLabel: string }[] =
      prompt.candidates
        ? prompt.candidates.map((c) => ({
            searchRef: c.searchRef,
            print: c.print,
            fallbackLabel: `卡牌 #${c.print}`,
          }))
        : prompt.options.map((opt) => {
            const refStr = String(opt);
            const trailingIdx = Number(refStr.split("-").at(-1));
            let resolvedPrint: number | null = null;
            if (Number.isSafeInteger(trailingIdx) && trailingIdx >= 0) {
              if (prompt.zone === "discard") {
                resolvedPrint = selfPlayer.discard[trailingIdx] ?? null;
              } else if (prompt.zone === "bench") {
                const mon = selfPlayer.bench[trailingIdx];
                resolvedPrint = mon && !("faceDown" in mon) ? mon.print : null;
              }
            }
            return {
              searchRef: refStr,
              print: resolvedPrint,
              fallbackLabel: `${prompt.zone === "discard" ? "弃牌区" : "备战区"} #${trailingIdx + 1}`,
            };
          });

    // 3b. Compact centered look_top card showcase strip (e.g. Drakloak "侦察指令": look 2, pick 1)
    if (prompt.filterDesc === "look_top") {
      const sourcePrint = envelope.view.promptMeta?.sourcePrint;
      const sourceName = sourcePrint ? catalog[sourcePrint]?.name : undefined;
      const pickedRef = selectedStrings[0] ?? null;
      const legalSet = new Set(prompt.options.map(String));
      const handleLookTopClick = (ref: string) => {
        if (!legalSet.has(ref)) return;
        if (pickedRef === ref && maxAllowed === 1) {
          onSubmitDecision({ kind: "select_cards", cards: [ref] });
          return;
        }
        setSelectedStrings([ref]);
      };

      return (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="查看牌库顶"
          data-testid="look-top-strip"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 85,
            backgroundColor: "rgba(15, 25, 45, 0.48)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="look-top-panel"
            style={{
              width: "min(94vw, 448px)",
              backgroundColor: "var(--surface)",
              borderRadius: 22,
              padding: isMobile ? 16 : 22,
              boxShadow: "0 20px 48px rgba(15,25,45,0.34)",
              outline: "none",
              textAlign: "center",
            }}
          >
            <div className="prompt-modal-hd center">
              <h3 style={{ margin: 0, fontSize: 16.5, fontWeight: 900, color: "var(--navy)" }}>
                {sourceName ? `${sourceName} · ` : ""}查看牌库顶 {candidates.length} 张
              </h3>
              {peekBtn}
            </div>
            <p style={{ margin: "5px 0 16px", fontSize: 12, color: "var(--ink2)" }}>
              点选 1 张加入手牌，另一张将放回牌库底
            </p>
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                gap: isMobile ? 14 : 22,
                alignItems: "flex-start",
              }}
            >
              {candidates.map((cand) => {
                const card = cand.print !== null ? catalog[cand.print] : undefined;
                const picked = pickedRef === cand.searchRef;
                const otherPicked = pickedRef !== null && !picked;
                const legal = legalSet.has(cand.searchRef);
                return (
                  <div
                    key={cand.searchRef}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    {card ? (
                      <div className="search-card-tile">
                        <CardFace
                          card={card}
                          width={isMobile ? 132 : 168}
                          density="full"
                          playable={legal && !picked}
                          selected={picked}
                          dimmed={otherPicked}
                          onClick={
                            legal
                              ? () => handleLookTopClick(cand.searchRef)
                              : () => setZoomCard?.(card)
                          }
                        />
                        <button
                          type="button"
                          className="pzoom"
                          aria-label={`放大查看 ${card.name}`}
                          data-testid={`search-zoom-${cand.searchRef}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setZoomCard?.(card);
                          }}
                        >
                          <UiIcon name="search" size={12} strokeWidth={2.4} />
                        </button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => handleLookTopClick(cand.searchRef)}>
                        {cand.fallbackLabel}
                      </button>
                    )}
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 800,
                        padding: "3px 10px",
                        borderRadius: 999,
                        backgroundColor: picked
                          ? "#def7ec"
                          : otherPicked
                            ? "var(--surface2)"
                            : "transparent",
                        color: picked ? "#087d56" : "var(--ink2)",
                      }}
                    >
                      {picked ? "加入手牌" : otherPicked ? "放回牌库底" : (card?.name ?? "")}
                    </span>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              data-testid="look-top-confirm-btn"
              disabled={!validCount}
              onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
              style={{
                marginTop: 16,
                width: "100%",
                border: "none",
                borderRadius: 12,
                padding: "11px 16px",
                backgroundColor: validCount ? "var(--yellow)" : "var(--line)",
                color: validCount ? "var(--navy)" : "var(--ink3)",
                fontWeight: 900,
                fontSize: 14,
                cursor: validCount ? "pointer" : "not-allowed",
              }}
            >
              {validCount ? "确认加入手牌（其余放回牌库底）" : "请先点击选择 1 张卡牌"}
            </button>
          </div>
        </div>
      );
    }

    // 3c. Full Deck / Discard Search Modal
    const { title, confirm } = selectionLabels(prompt);
    const legalRefs = new Set(prompt.options.map(String));
    const usedBuckets = new Set(
      prompt.candidates
        ?.filter((c) => c.bucket && selectedStrings.includes(c.searchRef))
        .map((c) => c.bucket),
    );
    for (const c of prompt.candidates ?? []) {
      if (c.bucket && usedBuckets.has(c.bucket) && !selectedStrings.includes(c.searchRef)) {
        legalRefs.delete(c.searchRef);
      }
    }
    const visible = candidates.filter((c) => {
      const card = c.print === null ? undefined : catalog[c.print];
      return (
        (category === "all" || card?.category === category) &&
        (card?.name ?? c.fallbackLabel).includes(search.trim())
      );
    });
    const selectableList = visible.filter((c) => legalRefs.has(c.searchRef));
    const readonlyList = visible.filter((c) => !legalRefs.has(c.searchRef));

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="deck-search-modal"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 85,
          backgroundColor: "rgba(15, 25, 45, 0.72)",
          backdropFilter: "blur(6px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          style={{
            width: "min(96vw, 760px)",
            maxHeight: "86vh",
            backgroundColor: "var(--surface)",
            borderRadius: 22,
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            outline: "none",
          }}
        >
          <div
            style={{
              padding: "16px 20px",
              borderBottom: "1px solid var(--line)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
                {title}
                （可选 {minReq === maxAllowed ? maxAllowed : `${minReq}–${maxAllowed}`} 张）
              </h3>
              <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 2 }}>
                已选 {selectedStrings.length} 张 ·{" "}
                {prompt.filterDesc === "one_per_category" ? "每类最多选 1 张" : "确认后将自动结算"}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
              {peekBtn}
              <button
                type="button"
                data-testid="deck-search-confirm-btn"
                disabled={!validCount}
                onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
                style={{
                  border: "none",
                  borderRadius: 11,
                  padding: "10px 14px",
                  flexShrink: 0,
                  minHeight: 44,
                  backgroundColor: validCount ? "var(--yellow)" : "var(--line)",
                  color: validCount ? "var(--navy)" : "var(--ink3)",
                  fontWeight: 900,
                  cursor: validCount ? "pointer" : "not-allowed",
                }}
              >
                {confirm}
              </button>
            </div>
          </div>
          <div
            style={{
              padding: 18,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div className="search-tools">
              <input
                aria-label="搜索候选卡牌"
                placeholder="搜索卡名"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {["all", "pokemon", "trainer", "energy"].map((id, i) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={category === id}
                  onClick={() => setCategory(id)}
                >
                  {["全部", "宝可梦", "训练家", "能量"][i]}
                </button>
              ))}
            </div>
            <div>
              <div
                style={{ fontSize: 12, fontWeight: 800, color: "var(--mint-d)", marginBottom: 8 }}
              >
                符合条件的可选卡牌 ({selectableList.length})
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(5, 1fr)",
                  gap: 10,
                }}
              >
                {selectableList.map((cand) => {
                  const card = cand.print !== null ? catalog[cand.print] : undefined;
                  const picked = selectedStrings.includes(cand.searchRef);
                  if (!card) {
                    return (
                      <button
                        key={cand.searchRef}
                        type="button"
                        onClick={() => toggleRef(cand.searchRef)}
                        style={{
                          border: picked ? "2px solid var(--blue)" : "1px solid var(--line)",
                          borderRadius: 12,
                          padding: 12,
                          backgroundColor: picked ? "#e7f1fe" : "var(--surface2)",
                          fontWeight: 800,
                          fontSize: 12.5,
                          cursor: "pointer",
                        }}
                      >
                        {cand.fallbackLabel}
                      </button>
                    );
                  }
                  return (
                    <div key={cand.searchRef} className="search-card-tile">
                      <CardFace
                        card={card}
                        width="100%"
                        density="compact"
                        playable={!picked}
                        selected={picked}
                        onClick={() => toggleRef(cand.searchRef)}
                      />
                      <button
                        type="button"
                        className="pzoom"
                        aria-label={`放大查看 ${card.name}`}
                        data-testid={`search-zoom-${cand.searchRef}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setZoomCard?.(card);
                        }}
                      >
                        <UiIcon name="search" size={12} strokeWidth={2.4} />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
            {readonlyList.length > 0 && (
              <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
                <div
                  style={{ fontSize: 12, fontWeight: 700, color: "var(--ink3)", marginBottom: 8 }}
                >
                  其他区域卡牌（只读 · 点击放大）
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(5, 1fr)",
                    gap: 10,
                  }}
                >
                  {readonlyList.map((cand) => {
                    const card = cand.print !== null ? catalog[cand.print] : undefined;
                    if (!card) return null;
                    return (
                      <CardFace
                        key={cand.searchRef}
                        card={card}
                        width="100%"
                        density="compact"
                        dimmed
                        onClick={() => setZoomCard?.(card)}
                        style={{ cursor: "zoom-in" }}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 4. Fallback Select Target modal (standalone only; live board uses zero-scrim direct targeting)
  if (prompt.kind === "select_target") {
    const title = (prompt.reason && REASON_LABELS[prompt.reason]) || "选择效果目标";
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="select-target-modal"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 85,
          backgroundColor: "rgba(15, 25, 45, 0.68)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          style={{
            width: "min(92vw, 460px)",
            maxHeight: "86dvh",
            overflowY: "auto",
            backgroundColor: "var(--surface)",
            borderRadius: 20,
            padding: 20,
            outline: "none",
          }}
        >
          <h3 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 900 }}>{title}</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {prompt.options.map((opt) => {
              const target = String(opt);
              return (
                <button
                  key={target}
                  type="button"
                  onClick={() => onSubmitDecision({ kind: "select_target", target })}
                  style={{
                    border: "1.5px solid var(--line)",
                    borderRadius: 12,
                    padding: "11px 14px",
                    backgroundColor: "var(--surface2)",
                    color: "var(--navy)",
                    fontWeight: 800,
                    fontSize: 13.5,
                    cursor: "pointer",
                    textAlign: "left",
                  }}
                >
                  {resolveTargetLabel(catalog, target, seat, envelope, false)}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 5. Fallback Allocate Counters modal (standalone only; live board allocates in-place on cards)
  if (prompt.kind === "allocate_counters") {
    const total = prompt.total ?? 1;
    const used = allocations.reduce((a, b) => a + b, 0);
    const ready =
      allocations.length === prompt.options.length &&
      (used === total || (prompt.allowZero && used < total));
    const full = (index: number) =>
      used >= total || (allocations[index] ?? 0) >= (prompt.maxPerTarget ?? total);
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="分配伤害指示物"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 85,
          backgroundColor: "rgba(15,25,45,0.68)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          style={{
            width: "min(92vw, 460px)",
            maxHeight: "86dvh",
            overflowY: "auto",
            backgroundColor: "var(--surface)",
            borderRadius: 20,
            padding: 20,
            outline: "none",
          }}
        >
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
            分配伤害指示物（已分配 {used} / {total}）
          </h3>
          {prompt.maxPerTarget && (
            <p>
              每只最多 {prompt.maxPerTarget} 个{prompt.allowZero ? "，可跳过" : ""}
            </p>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
            {prompt.options.map((opt, idx) => (
              <div
                key={String(opt)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "8px 12px",
                  borderRadius: 12,
                  backgroundColor: "var(--surface2)",
                  gap: 8,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 700 }}>
                  {resolveTargetLabel(catalog, String(opt), seat, envelope, true)}
                </span>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  <button
                    type="button"
                    aria-label="减少伤害指示物"
                    onClick={() =>
                      setAllocations((prev) =>
                        prev.map((v, i) => (i === idx ? Math.max(0, v - 1) : v)),
                      )
                    }
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      backgroundColor: "#fff",
                      cursor: "pointer",
                    }}
                  >
                    <UiIcon name="minus" size={14} />
                  </button>
                  <span style={{ minWidth: 20, textAlign: "center", fontWeight: 800 }}>
                    {allocations[idx] ?? 0}
                  </span>
                  <button
                    type="button"
                    aria-label="增加伤害指示物"
                    disabled={full(idx)}
                    onClick={() =>
                      setAllocations((prev) => prev.map((v, i) => (i === idx ? v + 1 : v)))
                    }
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      border: "1px solid var(--line)",
                      backgroundColor: "#fff",
                      cursor: full(idx) ? "not-allowed" : "pointer",
                    }}
                  >
                    <UiIcon name="plus" size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={!ready}
            onClick={() => onSubmitDecision({ kind: "allocate_counters", allocations })}
            style={{
              marginTop: 16,
              width: "100%",
              border: "none",
              borderRadius: 12,
              padding: "10px 16px",
              backgroundColor: ready ? "var(--yellow)" : "var(--line)",
              color: ready ? "var(--navy)" : "var(--ink3)",
              fontWeight: 900,
              cursor: ready ? "pointer" : "not-allowed",
            }}
          >
            {prompt.allowZero && !used ? "跳过" : "确认分配"}
          </button>
        </div>
      </div>
    );
  }

  // 6. Rich Copy Attack Modal (Mew ex "基因侵入") with Opponent CardFace + Cost/Damage/Text
  if (prompt.kind === "resolve" && prompt.reason === "copy_attack") {
    const oppActive = envelope.view.players[seat === "A" ? "B" : "A"].active;
    const oppMon = oppActive && !("faceDown" in oppActive) ? oppActive : null;
    const oppCard = oppMon ? catalog[oppMon.print] : undefined;
    const attackSlots = oppCard?.attacksSummary ?? [];

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="基因侵入 · 选择复制招式"
        data-testid="copy-attack-modal"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 85,
          backgroundColor: "rgba(15,25,45,0.68)",
          backdropFilter: "blur(5px)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
        }}
      >
        <div
          ref={dialogRef}
          tabIndex={-1}
          style={{
            width: "min(95vw, 580px)",
            maxHeight: "86vh",
            overflowY: "auto",
            backgroundColor: "var(--surface)",
            borderRadius: 22,
            padding: isMobile ? 16 : 22,
            outline: "none",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              marginBottom: 14,
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: "var(--navy)" }}>
                基因侵入 · 选择要借用的招式
              </h3>
              <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 2 }}>
                免费借用对手战斗宝可梦的 1 个招式，无需支付原招式能量费用
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
              {peekBtn}
              <span
                style={{
                  flexShrink: 0,
                  fontSize: 11,
                  fontWeight: 800,
                  padding: "4px 9px",
                  borderRadius: 999,
                  backgroundColor: "#def7ec",
                  color: "#087d56",
                }}
              >
                免费借用
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: isMobile ? "column" : "row",
              gap: 16,
              alignItems: isMobile ? "center" : "flex-start",
            }}
          >
            {oppCard && (
              <div
                style={{
                  flexShrink: 0,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <CardFace
                  card={oppCard}
                  width={isMobile ? 116 : 154}
                  density="full"
                  onClick={() => setZoomCard?.(oppCard)}
                />
                {oppMon && (
                  <span style={{ fontSize: 11.5, fontWeight: 800, color: "var(--ink2)" }}>
                    {oppCard.name} · HP {oppMon.hp}/{oppMon.maxHp ?? oppCard.hp}
                  </span>
                )}
              </div>
            )}

            <div
              style={{ flex: 1, width: "100%", display: "flex", flexDirection: "column", gap: 10 }}
            >
              {prompt.options.map((opt, idx) => {
                const atk = attackSlots.find((a) => a.id === String(opt));
                const name = atk?.name ?? `招式 ${idx + 1}`;
                const damage = atk?.damage ?? 0;
                const cost = atk?.cost ?? [];
                const text = atk?.text && atk.text !== name ? atk.text : "";

                return (
                  <button
                    key={`${String(opt)}-${idx}`}
                    type="button"
                    data-testid={`copy-attack-${idx}`}
                    onClick={() => onSubmitDecision({ kind: "resolve", index: idx })}
                    className="copy-attack-option"
                    style={{
                      border: "1.5px solid var(--line)",
                      borderRadius: 14,
                      padding: "12px 14px",
                      backgroundColor: "var(--surface2)",
                      cursor: "pointer",
                      textAlign: "left",
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <div
                        style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 2,
                            opacity: 0.85,
                          }}
                          title="原招式能量费用（免费借用）"
                        >
                          {cost.length === 0 ? (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 800,
                                padding: "1px 5px",
                                borderRadius: 999,
                                backgroundColor: "var(--line)",
                                color: "var(--navy)",
                              }}
                            >
                              0费
                            </span>
                          ) : (
                            cost.map((c, ci) => (
                              <EnergyIcon key={`${String(opt)}-e-${ci}`} code={c} size={15} />
                            ))
                          )}
                        </span>
                        <strong style={{ fontSize: 15, color: "var(--navy)" }}>{name}</strong>
                      </div>
                      <span
                        style={{
                          fontSize: 17,
                          fontWeight: 900,
                          color: damage > 0 ? "var(--coral-d)" : "var(--ink3)",
                          flexShrink: 0,
                        }}
                      >
                        {damage > 0 ? damage : "—"}
                      </span>
                    </div>
                    {text && (
                      <p
                        style={{
                          margin: 0,
                          fontSize: 12,
                          lineHeight: 1.45,
                          color: "var(--ink2)",
                        }}
                      >
                        {text}
                      </p>
                    )}
                    <div style={{ fontSize: 11, fontWeight: 700, color: "#087d56" }}>
                      免费借用此招式 · 点击立即发动
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 7. Interactive choose_order / rps / overflow / resolve (borrow/reroll/etc.) / choose_option
  const moveOrderItem = (index: number, delta: -1 | 1) => {
    setOrderedOptions((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const temp = next[index]!;
      next[index] = next[target]!;
      next[target] = temp;
      return next;
    });
  };

  const viewingCards = envelope.view.viewing ?? null;
  const provisionalCoins = envelope.view.provisionalCoins ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="效果裁定与选择"
      data-testid="generic-prompt-modal"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 85,
        backgroundColor: "rgba(15,25,45,0.68)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        style={{
          width: "min(94vw, 480px)",
          maxHeight: "86vh",
          overflowY: "auto",
          backgroundColor: "var(--surface)",
          borderRadius: 20,
          padding: 20,
          outline: "none",
        }}
      >
        <div className="prompt-modal-hd">
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
            {prompt.kind === "rps"
              ? "猜拳裁定"
              : prompt.kind === "overflow"
                ? `场上超出上限，请选择 ${prompt.exact ?? 1} 项弃置`
                : prompt.kind === "choose_order"
                  ? "调整结算顺序"
                  : "选择结算选项"}
          </h3>
          {peekBtn}
        </div>
        {prompt.reason && (
          <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "var(--ink2)" }}>
            {REASON_LABELS[prompt.reason] ?? prompt.reason}
          </p>
        )}

        {viewingCards && viewingCards.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: "var(--blue)", marginBottom: 6 }}>
              当前公开检视的手牌 ({viewingCards.length})
            </div>
            <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
              {viewingCards.map((pid, idx) => {
                const c = catalog[pid];
                if (!c) return null;
                return <CardFace key={`${pid}-${idx}`} card={c} width={68} density="micro" />;
              })}
            </div>
          </div>
        )}

        {provisionalCoins && provisionalCoins.length > 0 && (
          <div
            style={{
              marginBottom: 14,
              padding: "10px 12px",
              borderRadius: 12,
              backgroundColor: "var(--surface2)",
              fontSize: 13,
              fontWeight: 800,
            }}
          >
            当前硬币结果：{provisionalCoins.map((c) => (c ? "正面" : "反面")).join(" / ")}
          </div>
        )}

        {prompt.kind === "rps" ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
            {(
              [
                { sign: "rock", label: "石头" },
                { sign: "paper", label: "布" },
                { sign: "scissors", label: "剪刀" },
              ] as const
            ).map((item) => (
              <button
                key={item.sign}
                type="button"
                onClick={() => onSubmitDecision({ kind: "rps", sign: item.sign })}
                style={{
                  border: "1.5px solid var(--line)",
                  borderRadius: 12,
                  padding: "12px 10px",
                  backgroundColor: "var(--surface2)",
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : prompt.kind === "overflow" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {prompt.options.map((opt) => {
                const idx = Number(opt);
                const picked = selectedNumbers.includes(idx);
                const benchMon =
                  prompt.overflow?.kind === "bench" ? selfPlayer.bench[idx] : undefined;
                const label =
                  benchMon && !("faceDown" in benchMon)
                    ? `备战 #${idx + 1} · ${catalog[benchMon.print]?.name ?? "宝可梦"}`
                    : `位置 #${idx + 1}`;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      setSelectedNumbers((prev) =>
                        prev.includes(idx) ? prev.filter((n) => n !== idx) : [...prev, idx],
                      )
                    }
                    style={{
                      border: picked ? "2px solid var(--coral)" : "1px solid var(--line)",
                      borderRadius: 10,
                      padding: "8px 14px",
                      backgroundColor: picked ? "#fff1f2" : "var(--surface2)",
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={selectedNumbers.length !== (prompt.exact ?? 1)}
              onClick={() => onSubmitDecision({ kind: "overflow", indices: selectedNumbers })}
              style={{
                border: "none",
                borderRadius: 12,
                padding: "10px 16px",
                backgroundColor:
                  selectedNumbers.length === (prompt.exact ?? 1) ? "var(--yellow)" : "var(--line)",
                color:
                  selectedNumbers.length === (prompt.exact ?? 1) ? "var(--navy)" : "var(--ink3)",
                fontWeight: 900,
                cursor: selectedNumbers.length === (prompt.exact ?? 1) ? "pointer" : "not-allowed",
              }}
            >
              确认弃置 ({selectedNumbers.length}/{prompt.exact ?? 1})
            </button>
          </div>
        ) : prompt.kind === "choose_order" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {orderedOptions.map((optNum, idx) => (
              <div
                key={optNum}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "8px 12px",
                  borderRadius: 12,
                  backgroundColor: "var(--surface2)",
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 800 }}>
                  第 {idx + 1} 位 · 效果分支 #{optNum + 1}
                </span>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveOrderItem(idx, -1)}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: "4px 8px",
                      backgroundColor: "#ffffff",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: idx === 0 ? "not-allowed" : "pointer",
                    }}
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    disabled={idx === orderedOptions.length - 1}
                    onClick={() => moveOrderItem(idx, 1)}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 8,
                      padding: "4px 8px",
                      backgroundColor: "#ffffff",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: idx === orderedOptions.length - 1 ? "not-allowed" : "pointer",
                    }}
                  >
                    下移
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => onSubmitDecision({ kind: "choose_order", order: orderedOptions })}
              style={{
                width: "100%",
                border: "none",
                borderRadius: 12,
                padding: "11px 16px",
                backgroundColor: "var(--yellow)",
                color: "var(--navy)",
                fontWeight: 900,
                cursor: "pointer",
              }}
            >
              确认排列顺序
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {prompt.options.map((opt, idx) => (
              <button
                key={`${String(opt)}-${idx}`}
                type="button"
                onClick={() =>
                  onSubmitDecision(
                    prompt.kind === "resolve"
                      ? { kind: "resolve", index: idx }
                      : { kind: "choose_option", option: Number(opt) || idx },
                  )
                }
                style={{
                  border: "1.5px solid var(--line)",
                  borderRadius: 12,
                  padding: "10px 14px",
                  backgroundColor: "var(--surface2)",
                  fontWeight: 800,
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                {prompt.reason === "counter_count"
                  ? `移动 ${opt} 个`
                  : String(opt) === "decline"
                    ? "不发动 / 保持原状"
                    : String(opt) === "reroll"
                      ? "发动重掷"
                      : `选项 ${idx + 1}（${String(opt)}）`}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
