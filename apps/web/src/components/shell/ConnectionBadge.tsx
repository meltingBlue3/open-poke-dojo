import { UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../../services/dojoStore";
import { remoteClient } from "../../services/remoteClient";
import styles from "./ShellInfoModals.module.css";

export function ConnectionBadge({ compact = false }: { compact?: boolean }) {
  const serverOnline = useDojoStore((s) => s.serverOnline);
  const realtimeStatus = useDojoStore((s) => s.realtimeStatus);
  const authToken = useDojoStore((s) => s.authToken);
  const sessionInitialized = useDojoStore((s) => s.sessionInitialized);
  const showToast = useDojoStore((s) => s.showToast);

  if (!sessionInitialized) return null;
  const isOffline = !serverOnline || realtimeStatus === "offline";
  const isReconnecting = realtimeStatus === "reconnecting";
  if (!isOffline && !isReconnecting) return null;

  const handleRetry = () => {
    if (authToken) {
      useDojoStore.setState({ realtimeStatus: "reconnecting" });
      remoteClient.connect(authToken);
      showToast("正在尝试重新连接服务器…");
    }
  };

  return (
    <button
      type="button"
      role="status"
      data-testid="connection-status-badge"
      className={`${styles.connBadge} ${isOffline ? styles.isOffline : ""} ${compact ? styles.connBadgeCompact : ""}`}
      title="点击尝试重新连接"
      onClick={handleRetry}
    >
      <UiIcon name="wifi-off" size={compact ? 12 : 13} />
      <span>
        {isOffline ? (compact ? "离线" : "服务连接已断开") : compact ? "重连中" : "正在重连…"}
      </span>
    </button>
  );
}
