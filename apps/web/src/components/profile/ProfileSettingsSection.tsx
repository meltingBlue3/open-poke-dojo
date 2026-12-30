import { useRef } from "react";
import { createPortal } from "react-dom";
import { UiIcon } from "@open-poke-dojo/ui";
import type { ProfileModel } from "./useProfileState";
import { AnimationSpeedSetting } from "./AnimationSpeedSetting";
import { ProfileAccountSection } from "./ProfileAccountSection";
import accountStyles from "./ProfileAccountSection.module.css";
import styles from "./ProfileSettingsSection.module.css";

function SettingToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="prof-set-row prof-set-toggle">
      <span className="prof-set-copy">
        <span className="prof-set-label">{label}</span>
        <span className="prof-set-desc">{description}</span>
      </span>
      <span className="prof-switch">
        <input
          type="checkbox"
          className="prof-switch-input"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="prof-switch-track" aria-hidden="true">
          <span className="prof-switch-thumb" />
        </span>
      </span>
    </label>
  );
}

function PrivacySettingsCard({ model }: { model: ProfileModel }) {
  const { account, updateSettings } = model;
  return (
    <div className="card-box prof-settings-card">
      <div className="prof-settings-card-hd">
        <span className="prof-settings-icon is-privacy" aria-hidden="true">
          <UiIcon name="shield" size={16} />
        </span>
        <div>
          <h3>社交与观战隐私</h3>
          <p>管理好友约战提醒与实时观战权限</p>
        </div>
      </div>

      <div className="prof-settings-list">
        <SettingToggleRow
          label="允许好友发起切磋邀请"
          description="开启后在任意页面接收好友房实时约战通知"
          checked={account.settings.allowInvites}
          onChange={(allowInvites) => updateSettings({ allowInvites })}
        />
        <SettingToggleRow
          label="允许好友实时观战"
          description="允许好友通过 6 位房号旁观你的公开视角对局"
          checked={account.settings.allowSpectate}
          onChange={(allowSpectate) => updateSettings({ allowSpectate })}
        />
      </div>
    </div>
  );
}

export function ProfileSettingsSection({ model }: { model: ProfileModel }) {
  const { account, updateSettings } = model;

  return (
    <section className="prof-settings-grid">
      <div className="card-box prof-settings-card">
        <div className="prof-settings-card-hd">
          <span className="prof-settings-icon is-control" aria-hidden="true">
            <UiIcon name="sliders" size={16} />
          </span>
          <div>
            <h3>对局操控与动效</h3>
            <p>调整出牌手势、回合节奏与悬停检卡体验</p>
          </div>
        </div>

        <div className="prof-settings-list">
          <AnimationSpeedSetting model={model} />

          <label className="prof-set-slider-row">
            <div className="prof-set-slider-hd">
              <div className="prof-set-copy">
                <span className="prof-set-label">拖拽与上滑灵敏度</span>
                <span className="prof-set-desc">控制移动端手牌起拖与侧抽屉滑动阈值</span>
              </div>
              <span className="prof-set-val">{account.settings.dragSensitivity.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              className="prof-range"
              min={0.6}
              max={1.6}
              step={0.1}
              value={account.settings.dragSensitivity}
              onChange={(e) => updateSettings({ dragSensitivity: Number(e.target.value) })}
            />
          </label>

          <SettingToggleRow
            label="自动跳过无操作阶段"
            description="当回合内没有可执行操作时自动推进流程"
            checked={account.settings.autoSkip}
            onChange={(autoSkip) => updateSettings({ autoSkip })}
          />

          <SettingToggleRow
            label="悬停查看高清卡面预览"
            description="桌面端悬停卡面时快速预览放大细节"
            checked={account.settings.hoverPreview}
            onChange={(hoverPreview) => updateSettings({ hoverPreview })}
          />
        </div>
      </div>

      <div className="prof-settings-col">
        <div className="card-box prof-settings-card">
          <div className="prof-settings-card-hd">
            <span className="prof-settings-icon is-audio" aria-hidden="true">
              <UiIcon name="bolt" size={16} />
            </span>
            <div>
              <h3>音效与音量</h3>
              <p>独立调节实战提示音与背景音乐</p>
            </div>
          </div>

          <div className="prof-settings-list">
            <label className="prof-set-slider-row">
              <div className="prof-set-slider-hd">
                <span className="prof-set-label">音量大小</span>
                <span className="prof-set-val">{account.settings.volume}%</span>
              </div>
              <input
                type="range"
                className="prof-range"
                min={0}
                max={100}
                value={account.settings.volume}
                onChange={(e) => updateSettings({ volume: Number(e.target.value) })}
              />
            </label>

            <SettingToggleRow
              label="对局音效"
              description="抽牌、附能、招式命中与硬币翻转提示音"
              checked={account.settings.sfxEnabled}
              onChange={(sfxEnabled) => updateSettings({ sfxEnabled })}
            />

            <SettingToggleRow
              label="背景音乐"
              description="大厅与对局过程中的柔和背景配乐"
              checked={account.settings.bgmEnabled}
              onChange={(bgmEnabled) => updateSettings({ bgmEnabled })}
            />
          </div>
        </div>

        <PrivacySettingsCard model={model} />
      </div>

      <div className={accountStyles.stack}>
        <ProfileAccountSection model={model} />
        <ProfileLogout model={model} />
      </div>
    </section>
  );
}

function ProfileLogout({ model }: { model: ProfileModel }) {
  const { account } = model;
  const logoutDialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className={styles.logout}
        data-testid="profile-logout-btn"
        onClick={() => logoutDialog.current?.showModal()}
      >
        <UiIcon name="log-out" size={16} />
        退出登录
      </button>
      {createPortal(
        <dialog
          ref={logoutDialog}
          className={styles.dialog}
          aria-labelledby="logout-title"
          aria-describedby="logout-description"
          onClick={(event) => {
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}
        >
          <div>
            <h3 id="logout-title">确认退出登录？</h3>
            <p id="logout-description">
              将退出当前账号「{account.nickname}」并销毁本次登录会话，返回登录页。
            </p>
            <div className={styles.actions}>
              <button
                type="button"
                className="btn btn-line"
                onClick={() => logoutDialog.current?.close()}
              >
                取消
              </button>
              <button type="button" className="btn btn-pri" onClick={model.logout}>
                确认退出
              </button>
            </div>
          </div>
        </dialog>,
        document.body,
      )}
    </>
  );
}
