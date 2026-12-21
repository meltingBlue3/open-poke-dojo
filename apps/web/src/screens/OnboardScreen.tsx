import { useState } from "react";
import { PRESET_DECKS } from "../services/catalog";
import { AVATAR_OPTIONS, TrainerGlyph, type AvatarAttribute } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { getDeckBreakdown } from "../utils/deckHelpers";
import { MobileStatus } from "../components/Brand";
import { ShowcaseFan, deckTheme } from "../components/ShowcaseFan";

const STARTER_DECKS = PRESET_DECKS.slice(0, 3);

export function OnboardScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const completeOnboarding = useDojoStore((s) => s.completeOnboarding);

  const [step, setStep] = useState<1 | 2>(1);
  const [nickname, setNickname] = useState(account.nickname || "道馆训练家");
  const [avatar, setAvatar] = useState<AvatarAttribute>(account.avatar);
  const [deckId, setDeckId] = useState<string>(STARTER_DECKS[0]?.id ?? "");
  const [submitting, setSubmitting] = useState(false);

  return (
    <>
      {isMobile && <MobileStatus />}
      <section className="onb-wrap">
        <div className="onb-dots">
          <i className={step === 1 ? "on" : ""} />
          <i className={step === 2 ? "on" : ""} />
        </div>
        <h2 className="onb-title">{step === 1 ? "创建训练家" : "选择初始卡组"}</h2>
        {step === 1 ? (
          <>
            <div className="av-grid">
              {[...AVATAR_OPTIONS.slice(1, 5), AVATAR_OPTIONS[0]!, AVATAR_OPTIONS[5]!].map(
                (opt) => (
                  <button
                    key={opt.id}
                    aria-label={opt.name}
                    className={`av-opt av-${opt.id === "dark" ? "darkness" : opt.id} ${avatar === opt.id ? "on" : ""}`}
                    data-testid={`avatar-opt-${opt.id}`}
                    onClick={() => setAvatar(opt.id)}
                  >
                    <TrainerGlyph attribute={opt.id} />
                  </button>
                ),
              )}
            </div>
            <div className="onb-name">
              <input
                data-testid="onboard-nickname-input"
                aria-label="训练家昵称"
                maxLength={24}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="训练家昵称"
              />
            </div>
            <div className="onb-acts">
              <button
                className="btn btn-y"
                style={{ minWidth: 200 }}
                data-testid="onboard-next-btn"
                onClick={() => setStep(2)}
              >
                下一步 →
              </button>
            </div>
          </>
        ) : (
          <>
            {!STARTER_DECKS.length && <p>当前卡池没有预组。进入道馆后可新建或导入卡组。</p>}
            <div className="starter-grid">
              {STARTER_DECKS.map((deck) => {
                const cards = getDeckBreakdown(deck.cards).coverCards;
                return (
                  <button
                    key={deck.id}
                    className={`st-card ${deckTheme(cards)} ${deckId === deck.id ? "on" : ""}`}
                    data-testid={`starter-deck-${deck.id}`}
                    onClick={() => setDeckId(deck.id)}
                  >
                    <ShowcaseFan cards={cards} variant="st" />
                    <span className="st-name">{deck.name}</span>
                  </button>
                );
              })}
            </div>
            <div className="onb-acts">
              <button className="btn btn-ghost" onClick={() => setStep(1)}>
                上一步
              </button>
              <button
                data-testid="onboard-finish-btn"
                className="btn btn-y"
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
              >
                进入道馆
              </button>
            </div>
          </>
        )}
      </section>
      {isMobile && <div className="m-home" />}
    </>
  );
}
