import { AVATAR_OPTIONS, TrainerGlyph, UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";

export function ProfileIdentityEditor({ model }: { model: ProfileModel }) {
  const {
    account,
    updateProfile,
    showToast,
    editingNick,
    setEditingNick,
    nickDraft,
    setNickDraft,
  } = model;
  return (
    <section className="card-box">
      <div className="box-hd">
        <h3>头像与训练家昵称</h3>
        <span style={{ fontSize: 12, color: "var(--ink3)", fontWeight: 700 }}>11 种官方属性</span>
      </div>
      <div className="avatar-picker">
        {AVATAR_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            aria-label={opt.name}
            data-testid={`profile-avatar-opt-${opt.id}`}
            className={`av-opt av-${opt.id === "dark" ? "darkness" : opt.id} ${account.avatar === opt.id ? "on" : ""}`}
            onClick={() => updateProfile({ avatar: opt.id })}
          >
            <TrainerGlyph attribute={opt.id} />
          </button>
        ))}
      </div>
      {editingNick ? (
        <form
          className="nickname-edit"
          onSubmit={(e) => {
            e.preventDefault();
            updateProfile({ nickname: nickDraft.trim() || account.nickname });
            setEditingNick(false);
            showToast("训练家昵称已更新");
          }}
        >
          <input
            aria-label="训练家昵称"
            data-testid="profile-nickname-input"
            maxLength={24}
            value={nickDraft}
            onChange={(e) => setNickDraft(e.target.value)}
          />
          <button
            type="submit"
            className="btn btn-y btn-sm"
            data-testid="profile-nickname-save-btn"
          >
            保存
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="nickname-edit"
          data-testid="profile-nickname-edit-btn"
          onClick={() => {
            setNickDraft(account.nickname);
            setEditingNick(true);
          }}
        >
          <span>{account.nickname}</span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              fontSize: 12,
              color: "var(--blue)",
              fontWeight: 700,
            }}
          >
            修改昵称
            <UiIcon name="settings" size={14} />
          </span>
        </button>
      )}
    </section>
  );
}
