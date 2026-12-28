import { useState, type FormEvent } from "react";
import {
  AVATAR_OPTIONS,
  TrainerAvatar,
  TrainerGlyph,
  type AvatarAttribute,
} from "@open-poke-dojo/ui";
import { Emblem } from "../components/Brand";
import { useDojoStore } from "../services/dojoStore";

export function OnboardScreen() {
  const account = useDojoStore((s) => s.account);
  const completeOnboarding = useDojoStore((s) => s.completeOnboarding);

  const [nickname, setNickname] = useState(account.nickname || "道馆训练家");
  const [avatar, setAvatar] = useState<AvatarAttribute>(account.avatar);
  const [submitting, setSubmitting] = useState(false);

  const selectedOption = AVATAR_OPTIONS.find((opt) => opt.id === avatar) ?? AVATAR_OPTIONS[0]!;
  const previewName = nickname.trim() || "道馆训练家";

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
        <div className="onb-brand-row">
          <span className="onb-brand-id">
            <span className="logo">
              <Emblem />
            </span>
            Open Poké Dojo
          </span>
          <span className="pill pill-blue">1 步创建 · 随时可改</span>
        </div>

        <div className="onb-head">
          <h2 className="onb-title">创建训练家</h2>
          <p className="onb-subtitle">选择你的代表属性徽章并起一个昵称，立即进入道馆自由组牌</p>
        </div>

        <div className="onb-preview-bar" aria-live="polite">
          <TrainerAvatar attribute={avatar} size={52} />
          <div className="onb-preview-copy">
            <b>{previewName}</b>
            <span>{selectedOption.name} · 全卡免费构筑</span>
          </div>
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
          <div className="onb-name-head">
            <label htmlFor="onboard-nickname-field">训练家昵称</label>
            <span>{nickname.length}/24</span>
          </div>
          <input
            id="onboard-nickname-field"
            data-testid="onboard-nickname-input"
            aria-label="训练家昵称"
            maxLength={24}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="输入训练家昵称"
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
