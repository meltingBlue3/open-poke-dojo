import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import { APP_BUILD_INFO, getCommitUrl } from "../buildInfo";
import { imageUrl } from "../cardImages";
import { Emblem } from "../components/Brand";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";
import styles from "./LoginScreen.module.css";

const SHOWCASE_CARDS = [
  ["cn:19577", "轰鸣月ex"],
  ["cn:14640", "古剑豹ex"],
  ["cn:16936", "喷火龙ex"],
  ["cn:23353", "皮卡丘ex"],
  ["cn:16904", "沙奈朵ex"],
] as const;

function LoginCardPreview({
  cardId,
  cardName,
  onClose,
}: {
  cardId: string;
  cardName: string;
  onClose: () => void;
}) {
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, active: false });
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previouslyFocused?.focus?.();
    };
  }, [onClose]);

  const handleMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") return;
    const rect = event.currentTarget.getBoundingClientRect();
    const px = (event.clientX - rect.left) / rect.width - 0.5;
    const py = (event.clientY - rect.top) / rect.height - 0.5;
    setTilt({ rx: -py * 16, ry: px * 18, active: true });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${cardName} 卡图预览`}
      data-testid="login-card-preview"
      className="login-card-zoom-backdrop"
      onClick={onClose}
    >
      <div
        className="login-card-zoom-stage"
        onClick={(e) => e.stopPropagation()}
        onPointerMove={handleMove}
        onPointerLeave={() => setTilt({ rx: 0, ry: 0, active: false })}
      >
        <div
          className={`login-card-zoom-card ${tilt.active ? "is-tilting" : ""}`}
          style={{ transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)` }}
        >
          <img src={imageUrl(cardId)!} alt={cardName} draggable={false} />
        </div>
      </div>
      <button
        ref={closeBtnRef}
        type="button"
        className="opd-zoom-close-btn"
        aria-label="关闭卡图"
        onClick={onClose}
      >
        <UiIcon name="close" size={20} />
      </button>
    </div>
  );
}

function LoginHeroShowcase({
  isMobile,
  failed,
  onImageError,
  onSelectPreview,
}: {
  isMobile: boolean;
  failed: Set<string>;
  onImageError: (id: string) => void;
  onSelectPreview: (id: string) => void;
}) {
  const visibleCards = isMobile ? SHOWCASE_CARDS.slice(1, 4) : SHOWCASE_CARDS;
  return (
    <section className={isMobile ? "m-login-hero" : "login-hero"}>
      <div className="hero-brand">
        <span className="logo">
          <Emblem />
        </span>
        <div className="hero-brand-t">
          <b>Open Poké Dojo</b>
          <span>Train. Battle. Improve.</span>
        </div>
      </div>
      <div className={isMobile ? "m-fan" : "hero-fan"} data-testid="login-card-fan">
        {visibleCards.map(([id, name], i) => {
          const url = imageUrl(id);
          const slot = i + (isMobile ? 2 : 1);
          const showImg = Boolean(url && !failed.has(id));
          return (
            <button
              key={id}
              type="button"
              className={`fan-c c${slot}`}
              data-testid={`login-fan-card-${i}`}
              onClick={() => onSelectPreview(id)}
              disabled={!showImg}
            >
              {showImg ? (
                <img
                  data-testid={`login-fan-inner-${i}`}
                  src={url!}
                  alt={name}
                  draggable={false}
                  onError={() => onImageError(id)}
                />
              ) : (
                <span className="fan-fallback" data-testid={`login-fan-inner-${i}`}>
                  {name}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {!isMobile && (
        <div className="hero-foot">
          <div className="hero-orbs" data-testid="login-hero-orbs">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((code) => (
              <EnergyIcon key={code} code={code} size={23} />
            ))}
          </div>
          <span className="hero-motto">By Trainers, for Trainers.</span>
        </div>
      )}
    </section>
  );
}

function LoginAuthFields({
  tab,
  forgotMode,
  email,
  password,
  authError,
  submitting,
  onChangeTab,
  onToggleForgot,
  onChangeEmail,
  onChangePassword,
  onOAuthEntry,
}: {
  tab: "login" | "register";
  forgotMode: boolean;
  email: string;
  password: string;
  authError: string | null;
  submitting: boolean;
  onChangeTab: (next: "login" | "register") => void;
  onToggleForgot: (next: boolean) => void;
  onChangeEmail: (val: string) => void;
  onChangePassword: (val: string) => void;
  onOAuthEntry: (provider: "GitHub" | "Google") => void;
}) {
  const submitLabel = forgotMode ? "发送重置链接" : tab === "register" ? "创建账号" : "进入道馆";
  return (
    <>
      {forgotMode ? (
        <button
          className="link-btn login-back-link"
          type="button"
          onClick={() => onToggleForgot(false)}
        >
          <UiIcon name="arrow-left" size={14} />
          返回登录
        </button>
      ) : (
        <div className="seg">
          {(["login", "register"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-label={t === "login" ? "登录" : "创建账号"}
              className={tab === t ? "on" : ""}
              onClick={() => onChangeTab(t)}
            >
              {t === "login" ? "登录" : "注册"}
            </button>
          ))}
        </div>
      )}

      <div className="field">
        <input
          aria-label="邮箱"
          type="email"
          autoComplete="email"
          placeholder="邮箱地址"
          value={email}
          onChange={(e) => onChangeEmail(e.target.value)}
        />
      </div>

      {!forgotMode && (
        <div className="field">
          <input
            aria-label="密码"
            type="password"
            autoComplete={tab === "login" ? "current-password" : "new-password"}
            placeholder={tab === "login" ? "密码" : "至少 8 位密码"}
            value={password}
            onChange={(e) => onChangePassword(e.target.value)}
          />
        </div>
      )}

      {!forgotMode && tab === "login" && (
        <div className="auth-meta">
          <button type="button" className="link-btn" onClick={() => onToggleForgot(true)}>
            忘记密码
          </button>
        </div>
      )}

      {authError && (
        <p role="alert" data-testid="auth-error" className="login-error">
          {authError}
        </p>
      )}

      <button
        type="submit"
        className="btn btn-y btn-full"
        data-testid="auth-submit-btn"
        disabled={submitting}
      >
        {submitLabel}
      </button>

      {!forgotMode && (
        <>
          <div className="auth-div">或</div>
          <div className="login-oauth-pair">
            <button
              type="button"
              className="oauth-btn"
              data-testid="oauth-github-btn"
              disabled={submitting}
              onClick={() => onOAuthEntry("GitHub")}
            >
              <UiIcon name="github" size={16} />
              GitHub
            </button>
            <button
              type="button"
              className="oauth-btn"
              data-testid="oauth-google-btn"
              disabled={submitting}
              onClick={() => onOAuthEntry("Google")}
            >
              <UiIcon name="google" size={16} />
              Google
            </button>
          </div>
        </>
      )}
    </>
  );
}

function LoginBuildMeta() {
  const commitUrl = getCommitUrl(APP_BUILD_INFO.commit);
  return (
    <div className={styles.buildMeta} data-testid="login-build-meta">
      <span>v{APP_BUILD_INFO.version}</span>
      <span aria-hidden="true">·</span>
      {commitUrl ? (
        <a
          href={commitUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.commitLink}
          title={`完整提交：${APP_BUILD_INFO.commit}`}
          data-testid="login-commit-hash"
        >
          <code className={styles.commitCode}>{APP_BUILD_INFO.commitLabel}</code>
        </a>
      ) : (
        <code className={styles.commitCode} data-testid="login-commit-hash">
          {APP_BUILD_INFO.commitLabel}
        </code>
      )}
    </div>
  );
}

export function LoginScreen() {
  const isMobile = useIsMobile();
  const loginWithAccount = useDojoStore((s) => s.loginWithAccount);
  const registerAccount = useDojoStore((s) => s.registerAccount);
  const showToast = useDojoStore((s) => s.showToast);

  const [tab, setTab] = useState<"login" | "register">("login");
  const [forgotMode, setForgotMode] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [failed, setFailed] = useState<Set<string>>(new Set());

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    setAuthError(null);
    if (forgotMode) {
      showToast(`已向 ${email || "您的邮箱"} 发送重置链接（本地演示）`);
      setForgotMode(false);
      return;
    }
    if (!email.trim() || !password) {
      setAuthError("请输入邮箱地址与密码");
      return;
    }
    if (tab === "register" && password.length < 8) {
      setAuthError("注册密码至少需要 8 位字符");
      return;
    }
    setSubmitting(true);
    try {
      const res =
        tab === "login"
          ? await loginWithAccount(email, password)
          : await registerAccount(email, password);
      if (!res.ok && res.error) setAuthError(res.error);
    } finally {
      setSubmitting(false);
    }
  };

  const fields = (
    <LoginAuthFields
      tab={tab}
      forgotMode={forgotMode}
      email={email}
      password={password}
      authError={authError}
      submitting={submitting}
      onChangeTab={(next) => {
        setTab(next);
        setAuthError(null);
      }}
      onToggleForgot={setForgotMode}
      onChangeEmail={setEmail}
      onChangePassword={setPassword}
      onOAuthEntry={(provider) => showToast(`${provider} 账号登录即将开放`)}
    />
  );

  const previewEntry = preview ? SHOWCASE_CARDS.find(([id]) => id === preview) : null;

  return (
    <div className={isMobile ? "m-login" : "w-login"}>
      <LoginHeroShowcase
        isMobile={isMobile}
        failed={failed}
        onImageError={(id) => setFailed((prev) => new Set(prev).add(id))}
        onSelectPreview={setPreview}
      />
      {isMobile ? (
        <form className="m-login-sheet" onSubmit={(e) => void handleSubmit(e)}>
          {fields}
          <LoginBuildMeta />
        </form>
      ) : (
        <div className="login-pane">
          <form className="login-card" onSubmit={(e) => void handleSubmit(e)}>
            {fields}
          </form>
          <LoginBuildMeta />
        </div>
      )}
      {previewEntry && (
        <LoginCardPreview
          cardId={previewEntry[0]}
          cardName={previewEntry[1]}
          onClose={() => setPreview(null)}
        />
      )}
    </div>
  );
}
