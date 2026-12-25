import type { ProfileModel } from "./useProfileState";

export function ProfileHeader({ model }: { model: ProfileModel }) {
  const { logout, subTab, setSubTab } = model;
  return (
    <header
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: 12,
        marginBottom: 18,
      }}
    >
      <div>
        <div
          style={{
            display: "inline-flex",
            gap: 6,
            backgroundColor: "var(--surface)",
            padding: 4,
            borderRadius: 12,
            border: "1px solid var(--line)",
            marginTop: 10,
          }}
        >
          {(
            [
              { id: "card", label: "名片" },
              { id: "history", label: "战绩" },
              { id: "cosmetics", label: "装扮" },
              { id: "settings", label: "设置" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`profile-tab-${t.id}`}
              onClick={() => setSubTab(t.id)}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "7px 14px",
                backgroundColor: subTab === t.id ? "var(--navy)" : "transparent",
                color: subTab === t.id ? "#ffffff" : "var(--ink2)",
                fontSize: 13,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      {subTab === "card" && (
        <button
          type="button"
          data-testid="profile-logout-btn"
          onClick={logout}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "8px 14px",
            backgroundColor: "var(--surface)",
            color: "var(--coral-d)",
            fontSize: 12.5,
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          退出登录
        </button>
      )}
    </header>
  );
}
