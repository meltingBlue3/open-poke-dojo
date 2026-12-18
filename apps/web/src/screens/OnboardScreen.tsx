import { useState } from "react";
import { PRESET_DECKS } from "@open-poke-dojo/cards";
import { AVATAR_OPTIONS, TrainerAvatar, UiIcon, type AvatarAttribute } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { getDeckBreakdown } from "../utils/deckHelpers";
import { DeckFanCover } from "../components/DeckFanCover";

const STARTER_DECKS = PRESET_DECKS.filter((d) => d.format === "standard").slice(0, 3);

export function OnboardScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const completeOnboarding = useDojoStore((s) => s.completeOnboarding);

  const [step, setStep] = useState<1 | 2>(1);
  const [nickname, setNickname] = useState(account.nickname || "道馆训练家");
  const [avatar, setAvatar] = useState<AvatarAttribute>(account.avatar);
  const [deckId, setDeckId] = useState<string>(STARTER_DECKS[0]!.id);
  const [submitting, setSubmitting] = useState(false);

  return (
    <div
      style={{
        minHeight: "100vh",
        width: "100%",
        background: "linear-gradient(155deg, #e2edfc 0%, #f1f5fc 55%, #dff5ea 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: isMobile ? 16 : 32,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: step === 1 ? 540 : 880,
          backgroundColor: "var(--surface)",
          borderRadius: 24,
          padding: isMobile ? 20 : 32,
          boxShadow: "0 20px 50px rgba(27,42,74,0.12)",
          border: "1px solid var(--line)",
        }}
      >
        {/* Step Progress Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 20,
          }}
        >
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--blue)" }}>
              第 {step} / 2 步 · 欢迎来到 Open Poké Dojo
            </div>
            <h1 style={{ margin: "4px 0 0", fontSize: isMobile ? 20 : 24, fontWeight: 900 }}>
              {step === 1 ? "设置训练家名片" : "选择初始 60 张标准预组"}
            </h1>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            {[1, 2].map((s) => (
              <span
                key={s}
                style={{
                  width: s === step ? 26 : 10,
                  height: 8,
                  borderRadius: 999,
                  backgroundColor: s <= step ? "var(--navy)" : "var(--line)",
                  transition: "width 0.2s ease",
                }}
              />
            ))}
          </div>
        </div>

        {step === 1 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                padding: 14,
                borderRadius: 16,
                backgroundColor: "var(--surface2)",
              }}
            >
              <TrainerAvatar attribute={avatar} size={56} activeTurn />
              <div style={{ flex: 1 }}>
                <label
                  style={{
                    display: "block",
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--ink2)",
                    marginBottom: 4,
                  }}
                >
                  训练家昵称
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  data-testid="onboard-nickname-input"
                  style={{
                    width: "100%",
                    border: "1.5px solid var(--line)",
                    borderRadius: 10,
                    padding: "9px 12px",
                    fontSize: 15,
                    fontWeight: 700,
                    color: "var(--navy)",
                    backgroundColor: "var(--surface)",
                  }}
                />
              </div>
            </div>

            <div>
              <div
                style={{ fontSize: 13, fontWeight: 700, color: "var(--ink2)", marginBottom: 10 }}
              >
                选择属性徽章头像（全免费矢量）
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(6, 1fr)",
                  gap: 10,
                }}
              >
                {AVATAR_OPTIONS.map((opt) => {
                  const active = opt.id === avatar;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`avatar-opt-${opt.id}`}
                      onClick={() => setAvatar(opt.id)}
                      style={{
                        border: active ? `2px solid ${opt.hex}` : "1.5px solid var(--line)",
                        borderRadius: 14,
                        padding: "12px 6px",
                        backgroundColor: active ? opt.softHex : "var(--surface)",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        gap: 8,
                        cursor: "pointer",
                      }}
                    >
                      <TrainerAvatar attribute={opt.id} size={42} />
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: "var(--navy)" }}>
                        {opt.name.slice(0, 2)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
              <button
                type="button"
                data-testid="onboard-next-btn"
                onClick={() => setStep(2)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 22px",
                  backgroundColor: "var(--navy)",
                  color: "#ffffff",
                  fontSize: 14.5,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                下一步：挑选初始卡组
                <UiIcon name="arrow-right" size={16} />
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <p style={{ margin: 0, fontSize: 13, color: "var(--ink2)" }}>
              所有卡牌与预组均免费解锁，选定后将自动设为当前主力出战卡组，随时可在卡组中心自由切换或改筑。
            </p>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: isMobile ? "1fr" : "repeat(3, 1fr)",
                gap: 14,
              }}
            >
              {STARTER_DECKS.map((deck) => {
                const selected = deck.id === deckId;
                const info = getDeckBreakdown(deck.cards);
                return (
                  <button
                    key={deck.id}
                    type="button"
                    data-testid={`starter-deck-${deck.id}`}
                    onClick={() => setDeckId(deck.id)}
                    style={{
                      textAlign: "left",
                      border: selected
                        ? `2.5px solid ${deck.accentHex}`
                        : "1.5px solid var(--line)",
                      borderRadius: 18,
                      padding: 16,
                      backgroundColor: selected ? "var(--surface2)" : "var(--surface)",
                      cursor: "pointer",
                      display: "flex",
                      flexDirection: "column",
                      gap: 10,
                      boxShadow: selected ? "0 10px 24px rgba(27,42,74,0.1)" : "none",
                    }}
                  >
                    <DeckFanCover cards={info.coverCards} cardWidth={64} height={106} />
                    <div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 6,
                        }}
                      >
                        <span style={{ fontSize: 15, fontWeight: 800, color: "var(--navy)" }}>
                          {deck.name}
                        </span>
                        <span
                          style={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: "2px 7px",
                            borderRadius: 999,
                            backgroundColor: "#e6f4ea",
                            color: "#1e7e34",
                          }}
                        >
                          标准 60 张
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 4 }}>
                        宝可梦 {info.pokemon} · 训练家 {info.trainer} · 能量 {info.energy}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <button
                type="button"
                onClick={() => setStep(1)}
                style={{
                  border: "1.5px solid var(--line)",
                  borderRadius: 12,
                  padding: "11px 16px",
                  backgroundColor: "var(--surface)",
                  color: "var(--navy)",
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: "pointer",
                }}
              >
                返回上一步
              </button>
              <button
                type="button"
                data-testid="onboard-finish-btn"
                disabled={submitting}
                onClick={async () => {
                  if (submitting) return;
                  setSubmitting(true);
                  try {
                    await completeOnboarding(nickname, avatar, deckId);
                  } finally {
                    setSubmitting(false);
                  }
                }}
                style={{
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 24px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  fontSize: 14.5,
                  cursor: submitting ? "wait" : "pointer",
                  opacity: submitting ? 0.78 : 1,
                }}
              >
                {submitting ? "正在保存..." : "完成引导，进入道馆主页"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
