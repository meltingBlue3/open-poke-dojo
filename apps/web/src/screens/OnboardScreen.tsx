import { useState, type FormEvent } from "react";
import { AVATAR_OPTIONS, TrainerGlyph, type AvatarAttribute } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import { MobileStatus } from "../components/Brand";

export function OnboardScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const completeOnboarding = useDojoStore((s) => s.completeOnboarding);

  const [nickname, setNickname] = useState(account.nickname || "道馆训练家");
  const [avatar, setAvatar] = useState<AvatarAttribute>(account.avatar);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await completeOnboarding(nickname, avatar);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      {isMobile && <MobileStatus />}
      <form className="onb-wrap" onSubmit={(e) => void handleSubmit(e)}>
        <h2 className="onb-title">创建训练家</h2>
        <div className="av-grid">
          {AVATAR_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-label={opt.name}
              className={`av-opt av-${opt.id === "dark" ? "darkness" : opt.id} ${avatar === opt.id ? "on" : ""}`}
              data-testid={`avatar-opt-${opt.id}`}
              onClick={() => setAvatar(opt.id)}
            >
              <TrainerGlyph attribute={opt.id} />
            </button>
          ))}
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
            type="submit"
            data-testid="onboard-finish-btn"
            className="btn btn-y"
            style={{ minWidth: 200 }}
            disabled={submitting}
          >
            进入道馆
          </button>
        </div>
      </form>
      {isMobile && <div className="m-home" />}
    </>
  );
}
