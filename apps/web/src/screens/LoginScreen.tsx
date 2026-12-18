import { useState, type FormEvent } from "react";
import { CARD_CATALOG } from "@open-poke-dojo/cards";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";

const FAN_PRINT_IDS_WEB = [12713, 32002, 32003, 16257, 212] as const;
const FAN_PRINT_IDS_MOBILE = [12713, 32003, 16257] as const;

const WEB_FAN_SLOTS = [
  { angle: -18, x: -168, y: 36, z: 1 },
  { angle: -9, x: -86, y: 12, z: 2 },
  { angle: 0, x: 0, y: 0, z: 3 },
  { angle: 9, x: 86, y: 12, z: 4 },
  { angle: 18, x: 168, y: 36, z: 5 },
] as const;

const MOBILE_FAN_SLOTS = [
  { angle: -13, x: -72, y: 16, z: 1 },
  { angle: 0, x: 0, y: 0, z: 2 },
  { angle: 13, x: 72, y: 16, z: 3 },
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

  const fanIds = isMobile ? FAN_PRINT_IDS_MOBILE : FAN_PRINT_IDS_WEB;
  const fanSlots = isMobile ? MOBILE_FAN_SLOTS : WEB_FAN_SLOTS;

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

  return (
    <div
      style={{
        minHeight: "100vh",
        width: "100%",
        background: "linear-gradient(155deg, #dce9fb 0%, #eef3fc 48%, #d7f1e5 100%)",
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
        alignItems: "center",
        justifyContent: "center",
        padding: isMobile ? "18px 0 0" : "32px 48px",
        gap: isMobile ? 16 : 48,
      }}
    >
      {/* Card Fan Showcase */}
      <section
        aria-label="经典实卡扇形展台"
        style={{
          flex: isMobile ? "0 0 auto" : "1 1 560px",
          maxWidth: isMobile ? "100%" : 660,
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: isMobile ? "0 16px" : "0",
        }}
      >
        <div style={{ textAlign: "center", marginBottom: isMobile ? 14 : 26 }}>
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              padding: "5px 12px",
              borderRadius: 999,
              backgroundColor: "rgba(255,255,255,0.82)",
              border: "1px solid var(--line)",
              fontSize: 12,
              fontWeight: 700,
              color: "var(--navy)",
              marginBottom: 10,
            }}
          >
            <span
              style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: "var(--mint)" }}
            />
            非营利 · 开源 · 专注构筑与实战练牌
          </div>
          <h1
            style={{
              margin: 0,
              fontSize: isMobile ? 26 : 38,
              fontWeight: 900,
              letterSpacing: "-0.02em",
              color: "var(--navy)",
            }}
          >
            Open Poké Dojo
          </h1>
          <p style={{ margin: "6px 0 0", fontSize: isMobile ? 13 : 15, color: "var(--ink2)" }}>
            Train. Battle. Improve. · By Trainers, for Trainers.
          </p>
        </div>

        {/* Fan Container: outer slot holds angle & z-index; inner card lifts ONLY translateY(-7.5%) */}
        <div
          data-testid="login-card-fan"
          style={{
            position: "relative",
            width: "100%",
            maxWidth: isMobile ? 320 : 580,
            height: isMobile ? 190 : 300,
            marginTop: isMobile ? 4 : 10,
          }}
        >
          {fanIds.map((printId, index) => {
            const card = CARD_CATALOG[printId];
            const slot = fanSlots[index]!;
            if (!card) return null;
            return (
              <div
                key={printId}
                className="opd-fan-slot"
                data-testid={`login-fan-card-${index}`}
                data-fan-angle={slot.angle}
                data-fan-z={slot.z}
                tabIndex={0}
                style={{
                  position: "absolute",
                  left: "50%",
                  top: isMobile ? 20 : 32,
                  width: isMobile ? 102 : 148,
                  transform: `translateX(calc(-50% + ${slot.x}px)) translateY(${slot.y}px) rotate(${slot.angle}deg)`,
                  zIndex: slot.z,
                  cursor: "pointer",
                  outline: "none",
                }}
              >
                <div className="opd-fan-inner" data-testid={`login-fan-inner-${index}`}>
                  <CardFace card={card} width="100%" density={isMobile ? "compact" : "medium"} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Auth Panel / Mobile Bottom Rounded Drawer */}
      <section
        style={{
          width: isMobile ? "100%" : 400,
          flexShrink: 0,
          backgroundColor: "var(--surface)",
          borderRadius: isMobile ? "24px 24px 0 0" : 24,
          padding: isMobile ? "22px 20px 28px" : "28px 28px 26px",
          boxShadow: "0 20px 50px rgba(27,42,74,0.12)",
          border: "1px solid rgba(255,255,255,0.8)",
          marginTop: isMobile ? "auto" : 0,
        }}
      >
        {!forgotMode ? (
          <>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                backgroundColor: "var(--surface2)",
                borderRadius: 12,
                padding: 4,
                marginBottom: 18,
              }}
            >
              {(["login", "register"] as const).map((modeKey) => (
                <button
                  key={modeKey}
                  type="button"
                  onClick={() => {
                    setTab(modeKey);
                    setPassword("");
                    setAuthError(null);
                  }}
                  style={{
                    border: "none",
                    borderRadius: 9,
                    padding: "9px 12px",
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: "pointer",
                    backgroundColor: tab === modeKey ? "var(--surface)" : "transparent",
                    color: tab === modeKey ? "var(--navy)" : "var(--ink2)",
                    boxShadow: tab === modeKey ? "0 2px 8px rgba(27,42,74,0.08)" : "none",
                  }}
                >
                  {modeKey === "login" ? "训练家登录" : "创建账号"}
                </button>
              ))}
            </div>

            <form
              onSubmit={handleSubmit}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "var(--ink2)",
                }}
              >
                邮箱地址
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="trainer@opendojo.org"
                  style={{
                    border: "1.5px solid var(--line)",
                    borderRadius: 11,
                    padding: "10px 12px",
                    fontSize: 14,
                    color: "var(--navy)",
                    backgroundColor: "var(--surface2)",
                  }}
                />
              </label>

              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: "var(--ink2)",
                }}
              >
                密码
                <input
                  type="password"
                  required
                  minLength={tab === "register" ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === "register" ? "至少 8 位密码" : "输入登录密码"}
                  style={{
                    border: "1.5px solid var(--line)",
                    borderRadius: 11,
                    padding: "10px 12px",
                    fontSize: 14,
                    color: "var(--navy)",
                    backgroundColor: "var(--surface2)",
                  }}
                />
              </label>

              {tab === "login" && (
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    onClick={() => setForgotMode(true)}
                    style={{
                      border: "none",
                      background: "none",
                      color: "var(--blue)",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer",
                      padding: 0,
                    }}
                  >
                    忘记密码？
                  </button>
                </div>
              )}

              {authError && (
                <div
                  role="alert"
                  data-testid="auth-error"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    color: "var(--coral-d)",
                    backgroundColor: "#fff1f2",
                    border: "1px solid #fecdd3",
                    borderRadius: 10,
                    padding: "8px 10px",
                  }}
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                data-testid="auth-submit-btn"
                disabled={submitting}
                style={{
                  marginTop: 4,
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 16px",
                  backgroundColor: "var(--navy)",
                  color: "#ffffff",
                  fontSize: 14.5,
                  fontWeight: 800,
                  cursor: submitting ? "wait" : "pointer",
                  opacity: submitting ? 0.75 : 1,
                }}
              >
                {submitting ? "连接中..." : tab === "login" ? "进入道馆" : "注册并选择初始卡组"}
              </button>
            </form>
          </>
        ) : (
          <form
            onSubmit={handleSubmit}
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>重置登录密码</h2>
              <button
                type="button"
                onClick={() => setForgotMode(false)}
                style={{
                  border: "none",
                  background: "none",
                  color: "var(--blue)",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                返回登录
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink2)", lineHeight: 1.5 }}>
              输入注册邮箱后，我们将发送一次性重置链接。
            </p>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{
                border: "1.5px solid var(--line)",
                borderRadius: 11,
                padding: "10px 12px",
                fontSize: 14,
                backgroundColor: "var(--surface2)",
              }}
            />
            <button
              type="submit"
              style={{
                border: "none",
                borderRadius: 12,
                padding: "11px 16px",
                backgroundColor: "var(--navy)",
                color: "#ffffff",
                fontWeight: 800,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              发送重置邮件
            </button>
          </form>
        )}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            margin: "16px 0 12px",
            color: "var(--ink3)",
            fontSize: 12,
          }}
        >
          <span style={{ flex: 1, height: 1, backgroundColor: "var(--line)" }} />
          <span>快捷入口</span>
          <span style={{ flex: 1, height: 1, backgroundColor: "var(--line)" }} />
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 10 }}>
          <button
            type="button"
            onClick={() => {
              void handleGuest();
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "9px 10px",
              borderRadius: 11,
              border: "1.5px solid var(--line)",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <UiIcon name="github" size={16} />
            GitHub
          </button>
          <button
            type="button"
            onClick={() => {
              void handleGuest();
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              padding: "9px 10px",
              borderRadius: 11,
              border: "1.5px solid var(--line)",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            <UiIcon name="google" size={16} />
            Google
          </button>
        </div>

        <button
          type="button"
          data-testid="guest-entry-btn"
          disabled={submitting}
          onClick={() => void handleGuest()}
          style={{
            width: "100%",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            padding: "11px 14px",
            borderRadius: 12,
            border: "none",
            backgroundColor: "var(--yellow)",
            color: "var(--navy)",
            fontSize: 14,
            fontWeight: 800,
            cursor: submitting ? "wait" : "pointer",
            opacity: submitting ? 0.78 : 1,
          }}
        >
          <UiIcon name="guest" size={17} />
          游客体验（立即选卡组练牌）
        </button>
      </section>
    </div>
  );
}
