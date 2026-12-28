import { useState, type FormEvent } from "react";
import { AVATAR_OPTIONS, TrainerGlyph, type AvatarAttribute } from "@open-poke-dojo/ui";
import { Emblem } from "../components/Brand";
import { useDojoStore } from "../services/dojoStore";

export function OnboardScreen() {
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
    <div className="onb-wrap">
      <form className="onb-card" onSubmit={(e) => void handleSubmit(e)}>
        <div className="onb-head">
          <span className="logo">
            <Emblem />
          </span>
          <h2 className="onb-title">创建训练家</h2>
        </div>

        <div className="av-grid" role="group" aria-label="选择属性头像">
          {AVATAR_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-label={opt.name}
              aria-pressed={avatar === opt.id}
              title={opt.name}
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
            className="btn btn-y onb-submit-btn"
            disabled={submitting}
          >
            进入道馆
          </button>
        </div>
      </form>
    </div>
  );
}
