import type { ProfileModel } from "./useProfileState";
import { AnimationSpeedSetting } from "./AnimationSpeedSetting";

export function ProfileSettingsSection({ model }: { model: ProfileModel }) {
  const { isMobile, account, updateSettings } = model;
  return (
    <section
      style={{
        backgroundColor: "var(--surface)",
        borderRadius: 20,
        padding: isMobile ? 16 : 24,
        border: "1px solid var(--line)",
        display: "flex",
        flexDirection: "column",
        gap: 16,
        maxWidth: 680,
      }}
    >
      <AnimationSpeedSetting model={model} />

      <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 14,
            fontWeight: 800,
          }}
        >
          <span>音量大小</span>
          <span>{account.settings.volume}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={account.settings.volume}
          onChange={(e) => updateSettings({ volume: Number(e.target.value) })}
        />
      </label>

      <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 14,
            fontWeight: 800,
          }}
        >
          <span>拖拽与上滑灵敏度</span>
          <span>{account.settings.dragSensitivity.toFixed(1)}x</span>
        </div>
        <input
          type="range"
          min={0.6}
          max={1.6}
          step={0.1}
          value={account.settings.dragSensitivity}
          onChange={(e) => updateSettings({ dragSensitivity: Number(e.target.value) })}
        />
      </label>

      {(
        [
          { key: "autoSkip", label: "自动跳过无操作阶段" },
          { key: "hoverPreview", label: "悬停查看高清卡面预览" },
          { key: "sfxEnabled", label: "对局音效" },
          { key: "bgmEnabled", label: "背景音乐" },
          { key: "allowInvites", label: "允许好友发起切磋邀请" },
          { key: "allowSpectate", label: "允许好友实时观战" },
        ] as const
      ).map((toggle) => (
        <label
          key={toggle.key}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 0",
            borderTop: "1px solid var(--line)",
            fontSize: 14,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          <span>{toggle.label}</span>
          <input
            type="checkbox"
            checked={account.settings[toggle.key]}
            onChange={(e) => updateSettings({ [toggle.key]: e.target.checked })}
            style={{ width: 18, height: 18, accentColor: "var(--navy)" }}
          />
        </label>
      ))}
    </section>
  );
}
