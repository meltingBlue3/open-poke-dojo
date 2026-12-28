import { UiIcon, type UiIconName } from "@open-poke-dojo/ui";
import type { ProfileModel, ProfileSubTab } from "./useProfileState";

const PROFILE_TABS: readonly { id: ProfileSubTab; label: string; icon: UiIconName }[] = [
  { id: "card", label: "名片", icon: "user" },
  { id: "history", label: "战绩", icon: "history" },
  { id: "cosmetics", label: "装扮", icon: "palette" },
  { id: "settings", label: "设置", icon: "settings" },
];

export function ProfileHeader({ model }: { model: ProfileModel }) {
  const { logout, subTab, setSubTab } = model;
  return (
    <header className="prof-header">
      <div className="prof-tabs" role="group" aria-label="个人中心栏目">
        {PROFILE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`profile-tab-${t.id}`}
            aria-pressed={subTab === t.id}
            className={subTab === t.id ? "prof-tab-btn is-active" : "prof-tab-btn"}
            onClick={() => setSubTab(t.id)}
          >
            <UiIcon name={t.icon} size={14} />
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {subTab === "card" && (
        <button
          type="button"
          className="prof-logout-btn"
          data-testid="profile-logout-btn"
          onClick={logout}
        >
          <UiIcon name="log-out" size={14} />
          <span>退出登录</span>
        </button>
      )}
    </header>
  );
}
