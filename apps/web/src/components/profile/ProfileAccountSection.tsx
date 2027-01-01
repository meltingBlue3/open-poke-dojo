import { useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Button, UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";
import dialogStyles from "./ProfileSettingsSection.module.css";
import styles from "./ProfileAccountSection.module.css";

function ChangePasswordDialog({
  dialogRef,
  model,
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  model: ProfileModel;
}) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const close = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setError(null);
    dialogRef.current?.close();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!currentPassword) return setError("请输入当前密码");
    if (newPassword.length < 8) return setError("新密码至少需要 8 位字符");
    if (newPassword !== confirmPassword) return setError("两次输入的新密码不一致");
    setError(null);
    setSubmitting(true);
    try {
      const res = await model.changePassword(currentPassword, newPassword);
      if (res.ok) {
        close();
        model.showToast("密码已修改，其他设备会话已退出");
      } else if (res.error) setError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      className={dialogStyles.dialog}
      aria-labelledby="change-password-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div>
        <h3 id="change-password-title">修改登录密码</h3>
        <p>修改后当前设备保持登录，其余已登录设备的会话将自动失效。</p>
        <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
          <div className={styles.field}>
            <label htmlFor="opd-cur-pwd">当前密码</label>
            <input
              id="opd-cur-pwd"
              type="password"
              autoComplete="current-password"
              className="field-control"
              data-testid="change-pwd-current"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="opd-new-pwd">新密码（至少 8 位）</label>
            <input
              id="opd-new-pwd"
              type="password"
              autoComplete="new-password"
              className="field-control"
              data-testid="change-pwd-next"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor="opd-confirm-pwd">确认新密码</label>
            <input
              id="opd-confirm-pwd"
              type="password"
              autoComplete="new-password"
              className="field-control"
              data-testid="change-pwd-confirm"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" data-testid="change-pwd-error" className={styles.error}>
              {error}
            </p>
          )}
          <div className={dialogStyles.actions}>
            <button type="button" className="btn btn-line" onClick={close}>
              取消
            </button>
            <button
              type="submit"
              className="btn btn-y"
              data-testid="change-pwd-submit"
              disabled={submitting}
            >
              {submitting ? "提交中…" : "确认修改"}
            </button>
          </div>
        </form>
      </div>
    </dialog>,
    document.body,
  );
}

function DeleteAccountDialog({
  dialogRef,
  model,
}: {
  dialogRef: React.RefObject<HTMLDialogElement | null>;
  model: ProfileModel;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const close = () => {
    setPassword("");
    setError(null);
    dialogRef.current?.close();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!password) {
      setError("请输入当前密码以确认注销");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await model.deleteAccount(password);
      if (res.ok) {
        close();
        model.showToast("账号已永久注销");
      } else if (res.error) {
        setError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <dialog
      ref={dialogRef}
      className={dialogStyles.dialog}
      aria-labelledby="delete-account-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div>
        <h3 id="delete-account-title">永久注销账号？</h3>
        <p>
          注销后将永久删除你的训练家资料、全部自建卡组与好友关系，且无法恢复；已完成的公开对局记录将保留供对手复盘。
        </p>
        {model.hasActiveMatch && (
          <div className={styles.warnBox} role="status">
            当前存在进行中的对局，请先结束或投降后再执行注销。
          </div>
        )}
        <form className={styles.form} onSubmit={(e) => void handleSubmit(e)}>
          <div className={styles.field}>
            <label htmlFor="opd-del-pwd">输入当前密码确认</label>
            <input
              id="opd-del-pwd"
              type="password"
              autoComplete="current-password"
              className="field-control"
              data-testid="delete-account-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && (
            <p role="alert" data-testid="delete-account-error" className={styles.error}>
              {error}
            </p>
          )}
          <div className={dialogStyles.actions}>
            <button type="button" className="btn btn-line" onClick={close}>
              取消
            </button>
            <Button
              type="submit"
              intent="danger"
              fullWidth
              data-testid="delete-account-submit"
              disabled={submitting || model.hasActiveMatch}
            >
              {submitting ? "注销中…" : "确认注销"}
            </Button>
          </div>
        </form>
      </div>
    </dialog>,
    document.body,
  );
}

export function ProfileAccountSection({ model }: { model: ProfileModel }) {
  const pwdDialog = useRef<HTMLDialogElement>(null);
  const delDialog = useRef<HTMLDialogElement>(null);

  return (
    <div className="card-box prof-settings-card" data-testid="account-security-card">
      <div className="prof-settings-card-hd">
        <span className={styles.icon} aria-hidden="true">
          <UiIcon name="key" size={16} />
        </span>
        <div>
          <h3>账号安全</h3>
          <p>管理登录密码与账号注销</p>
        </div>
      </div>

      <div className="prof-settings-list">
        <div className={styles.actionRow}>
          <div className="prof-set-copy">
            <span className="prof-set-label">修改登录密码</span>
            <span className="prof-set-desc">更新密码并使其他设备的登录会话失效</span>
          </div>
          <button
            type="button"
            className="btn btn-line btn-sm"
            data-testid="open-change-password-btn"
            onClick={() => pwdDialog.current?.showModal()}
          >
            修改密码
          </button>
        </div>

        <div className={styles.actionRow}>
          <div className="prof-set-copy">
            <span className="prof-set-label">注销账号</span>
            <span className="prof-set-desc">永久删除训练家档案、卡组与好友关系</span>
          </div>
          <button
            type="button"
            className={styles.dangerBtn}
            data-testid="open-delete-account-btn"
            onClick={() => delDialog.current?.showModal()}
          >
            注销账号
          </button>
        </div>
      </div>

      <ChangePasswordDialog dialogRef={pwdDialog} model={model} />
      <DeleteAccountDialog dialogRef={delDialog} model={model} />
    </div>
  );
}
