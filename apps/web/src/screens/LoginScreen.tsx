import { useState, type FormEvent } from "react";
import { imageUrl } from "../cardImages";
import { Emblem, MobileStatus } from "../components/Brand";
import { EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";

const showcase = [
  [19577, "轰鸣月ex"],
  [14640, "古剑豹ex"],
  [16936, "喷火龙ex"],
  [23353, "皮卡丘ex"],
  [16904, "沙奈朵ex"],
] as const;

export function LoginScreen() {
  const isMobile = useIsMobile();
  const loginWithAccount = useDojoStore((s) => s.loginWithAccount);
  const registerAccount = useDojoStore((s) => s.registerAccount);
  const loginAsGuest = useDojoStore((s) => s.loginAsGuest);
  const showToast = useDojoStore((s) => s.showToast);

  const [tab, setTab] = useState<"login" | "register">("login");
  const [forgotMode, setForgotMode] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [preview, setPreview] = useState<number | null>(null);
  const [failed, setFailed] = useState<Set<number>>(new Set());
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
      if (!res.ok && res.error) {
        setAuthError(res.error);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGuest = async () => {
    if (submitting) return;
    setAuthError(null);
    setSubmitting(true);
    try {
      await loginAsGuest();
    } finally {
      setSubmitting(false);
    }
  };

  const hero = (
    <>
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
        {(isMobile ? showcase.slice(1, 4) : showcase).map(([id, name], i) => {
          const url = imageUrl(id);
          const slot = i + (isMobile ? 2 : 1);
          return (
            <button
              key={id}
              className={`fan-c c${slot}`}
              data-testid={`login-fan-card-${i}`}
              onClick={() => setPreview(id)}
              disabled={!url || failed.has(id)}
            >
              {url && !failed.has(id) ? (
                <img
                  data-testid={`login-fan-inner-${i}`}
                  src={url}
                  alt={name}
                  draggable={false}
                  onError={() => setFailed((prev) => new Set(prev).add(id))}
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
    </>
  );
  return (
    <div className={isMobile ? "m-login" : "w-login"}>
      {isMobile && <MobileStatus light />}
      <section className={isMobile ? "m-login-hero" : "login-hero"}>{hero}</section>
      <form className={isMobile ? "m-login-sheet" : "login-pane"} onSubmit={handleSubmit}>
        {forgotMode ? (
          <button className="link-btn" type="button" onClick={() => setForgotMode(false)}>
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
                onClick={() => {
                  setTab(t);
                  setAuthError(null);
                }}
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
            placeholder="邮箱 / 训练家 ID"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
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
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
        )}
        {!forgotMode && tab === "login" && (
          <div className="auth-meta">
            <button type="button" className="link-btn" onClick={() => setForgotMode(true)}>
              忘记密码
            </button>
          </div>
        )}
        {authError && (
          <p role="alert" data-testid="auth-error" style={{ color: "var(--coral-d)" }}>
            {authError}
          </p>
        )}
        <button className="btn btn-y btn-full" data-testid="auth-submit-btn" disabled={submitting}>
          {forgotMode ? "发送重置链接" : tab === "register" ? "创建账号" : "进入道馆"}
        </button>
        {!forgotMode && (
          <>
            <div className="auth-div">或</div>
            <div className="oauth-row">
              {(["user", "github", "google"] as const).map((name, i) => (
                <button
                  type="button"
                  key={name}
                  className="oauth-btn"
                  data-testid={i === 0 ? "guest-entry-btn" : undefined}
                  disabled={submitting}
                  onClick={handleGuest}
                >
                  <UiIcon name={name} size={16} />
                  {["游客", "GitHub", "Google"][i]}
                </button>
              ))}
            </div>
          </>
        )}
        {isMobile && <div className="m-home" />}
      </form>
      {preview && (
        <button
          autoFocus
          aria-label="关闭卡图"
          className="fan-preview"
          onKeyDown={(e) => {
            if (e.key === "Escape") setPreview(null);
          }}
          onClick={() => setPreview(null)}
        >
          <img
            onPointerMove={(event) => {
              const el = event.currentTarget;
              const r = el.getBoundingClientRect();
              el.style.transform = `perspective(1100px) rotateX(${(0.5 - (event.clientY - r.top) / r.height) * 16}deg) rotateY(${((event.clientX - r.left) / r.width - 0.5) * 18}deg)`;
            }}
            onPointerLeave={(e) => {
              e.currentTarget.style.transform = "";
            }}
            src={imageUrl(preview)!}
            alt={showcase.find(([id]) => id === preview)?.[1]}
          />
        </button>
      )}
    </div>
  );
}
