import type { ProfileModel } from "./useProfileState";

export function AnimationSpeedSetting({ model }: { model: ProfileModel }) {
  const { account, updateSettings } = model;
  return (
    <div className="prof-set-row">
      <div className="prof-set-copy">
        <div className="prof-set-label">对局动效速度</div>
        <div className="prof-set-desc">调整攻击冲撞、抽牌与 AI 回合节奏</div>
      </div>
      <div className="prof-set-seg" role="group" aria-label="对局动效速度">
        {(
          [
            { id: "standard", label: "标准" },
            { id: "fast", label: "快速" },
          ] as const
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={account.settings.animationSpeed === s.id}
            className={
              account.settings.animationSpeed === s.id
                ? "prof-set-seg-btn is-active"
                : "prof-set-seg-btn"
            }
            onClick={() => updateSettings({ animationSpeed: s.id })}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
