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
    <section className="card-box prof-editor-card">
      <div className="box-hd">
        <h3>头像与训练家昵称</h3>
        <span className="prof-editor-hint">11 种官方属性</span>
      </div>

      <div className="prof-avatar-grid">
        {AVATAR_OPTIONS.map((opt) => {
          const active = account.avatar === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              title={opt.name}
              aria-label={opt.name}
              aria-pressed={active}
              data-testid={`profile-avatar-opt-${opt.id}`}
              className={`av-opt av-${opt.id === "dark" ? "darkness" : opt.id} ${active ? "on is-picked" : ""}`}
              onClick={() => updateProfile({ avatar: opt.id })}
            >
              <TrainerGlyph attribute={opt.id} />
              {active && (
                <span className="prof-avatar-check" aria-hidden="true">
                  <UiIcon name="check" size={10} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      {editingNick ? (
        <form
          className="nickname-edit prof-nick-form"
          onSubmit={(e) => {
            e.preventDefault();
            updateProfile({ nickname: nickDraft.trim() || account.nickname });
            setEditingNick(false);
            showToast("训练家昵称已更新");
          }}
        >
          <input
            type="text"
            aria-label="训练家昵称"
            data-testid="profile-nickname-input"
            className="field-control prof-nick-input"
            maxLength={24}
            value={nickDraft}
            onChange={(e) => setNickDraft(e.target.value)}
            autoFocus
          />
          <div className="prof-nick-actions">
            <button
              type="submit"
              className="btn btn-y btn-sm"
              data-testid="profile-nickname-save-btn"
            >
              保存
            </button>
            <button
              type="button"
              className="btn btn-line btn-sm"
              onClick={() => {
                setNickDraft(account.nickname);
                setEditingNick(false);
              }}
            >
              取消
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="nickname-edit prof-nick-trigger"
          data-testid="profile-nickname-edit-btn"
          onClick={() => {
            setNickDraft(account.nickname);
            setEditingNick(true);
          }}
        >
          <span className="prof-nick-value">{account.nickname}</span>
          <span className="prof-nick-cta">
            修改昵称
            <UiIcon name="settings" size={14} />
          </span>
        </button>
      )}
    </section>
  );
}
