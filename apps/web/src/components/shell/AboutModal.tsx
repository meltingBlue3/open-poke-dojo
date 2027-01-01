import { useEffect } from "react";
import { createPortal } from "react-dom";
import { UiIcon } from "@open-poke-dojo/ui";
import { APP_BUILD_INFO, APP_VERSION, getCommitUrl, ISSUES_URL, REPO_URL } from "../../buildInfo";
import { catalog } from "../../services/catalog";
import { Emblem } from "../Brand";
import styles from "./ShellInfoModals.module.css";

export { APP_VERSION, ISSUES_URL, REPO_URL };

export function AboutModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const commitUrl = getCommitUrl(APP_BUILD_INFO.commit);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="about-modal-title"
      data-testid="about-modal"
      onClick={onClose}
    >
      <div className={styles.card} onClick={(e) => e.stopPropagation()}>
        <div className={styles.head}>
          <div className={styles.headTitle}>
            <span className="logo" aria-hidden="true">
              <Emblem />
            </span>
            <div>
              <h2 id="about-modal-title">Open Poké Dojo</h2>
              <p>Train. Battle. Improve. · By Trainers, for Trainers.</p>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="关闭关于弹窗"
            onClick={onClose}
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.metaRow}>
            <span className="pill pill-blue">应用 v{APP_VERSION}</span>
            {commitUrl ? (
              <a
                href={commitUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`pill ${styles.commitPill}`}
                title={`完整提交：${APP_BUILD_INFO.commit}`}
                data-testid="about-commit-hash"
              >
                <span>提交</span>
                <code className={styles.commitCode}>{APP_BUILD_INFO.commitLabel}</code>
                <UiIcon name="external-link" size={11} />
              </a>
            ) : (
              <span className={`pill ${styles.commitPill}`} data-testid="about-commit-hash">
                <span>提交</span>
                <code className={styles.commitCode}>{APP_BUILD_INFO.commitLabel}</code>
              </span>
            )}
            <span className="pill pill-ok" data-testid="about-content-version">
              卡池 {catalog.contentVersion}
            </span>
            <span className="pill">MIT License</span>
          </div>

          <div className={styles.linkGrid}>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.repoLink}
              data-testid="about-github-link"
            >
              <span className={styles.repoLinkMain}>
                <UiIcon name="github" size={17} />
                <span>GitHub 开源仓库</span>
              </span>
              <UiIcon name="external-link" size={14} />
            </a>

            <a
              href={ISSUES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={styles.repoLink}
              data-testid="about-issues-link"
            >
              <span className={styles.repoLinkMain}>
                <UiIcon name="alert-circle" size={17} />
                <span>反馈问题 / 建议</span>
              </span>
              <UiIcon name="external-link" size={14} />
            </a>
          </div>

          <section className={styles.sectionBox}>
            <h3>非营利开源理念</h3>
            <p>
              Open Poké Dojo 由训练家社区共建，以 MIT
              协议开源。平台不设排名天梯、积分段位或付费抽卡门槛，所有已支持的官方卡池与免费装扮均开放给全部训练家用于构筑测试与切磋交流。
            </p>
          </section>

          <section className={styles.sectionBox}>
            <h3>知识产权免责声明</h3>
            <p>
              Open Poké Dojo 为非营利社区开源项目，与 The Pokémon Company、Nintendo、Creatures Inc.
              或 GAME FREAK Inc.
              无任何官方关联、背书或授权关系。所有宝可梦名称、卡牌文本与图像版权均归原权利人所有。
            </p>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
