import type { ProfileModel } from "./useProfileState";

export function AnimationSpeedSetting({ model }: { model: ProfileModel }) {
  const { account, updateSettings } = model;
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 800 }}>对局动效速度</div>
        <div style={{ fontSize: 12, color: "var(--ink2)" }}>调整攻击冲撞、抽牌与 AI 回合节奏</div>
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        {(
          [
            { id: "standard", label: "标准" },
            { id: "fast", label: "快速" },
          ] as const
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => updateSettings({ animationSpeed: s.id })}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 9,
              padding: "6px 12px",
              backgroundColor:
                account.settings.animationSpeed === s.id ? "var(--navy)" : "var(--surface2)",
              color: account.settings.animationSpeed === s.id ? "#ffffff" : "var(--navy)",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
