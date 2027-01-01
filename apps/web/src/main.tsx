import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setCardArtResolver } from "@open-poke-dojo/ui";
import { formatBuildLabel } from "./buildInfo";
import { ApiError, apiClient } from "./services/apiClient";
import { CatalogChanged, installCatalog, setPrintFaceLoader } from "./services/catalog";
import { catalogImage } from "./cardImages";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";

function renderBootError(root: HTMLElement) {
  root.replaceChildren();
  const wrap = document.createElement("div");
  wrap.setAttribute("role", "alert");
  wrap.setAttribute("data-testid", "boot-error-card");
  wrap.style.cssText =
    "min-height:100dvh;display:grid;place-items:center;padding:24px;background:#f4f7fc;color:#1b2a4a;font-family:system-ui,sans-serif;";
  const card = document.createElement("div");
  card.style.cssText =
    "max-width:420px;width:100%;background:#fff;border:1px solid #e4eaf4;border-radius:22px;padding:28px 24px;text-align:center;box-shadow:0 20px 48px rgba(20,35,68,0.1);";
  const heading = document.createElement("h1");
  heading.textContent = "无法连接 Open Poké Dojo";
  heading.style.cssText = "margin:0 0 10px;font-size:19px;font-weight:900;";
  const copy = document.createElement("p");
  copy.textContent = "未能加载卡牌目录，请检查网络连接或服务端状态后重试。";
  copy.style.cssText = "margin:0 0 20px;font-size:13.5px;line-height:1.6;color:#63708c;";
  const btn = document.createElement("button");
  btn.type = "button";
  btn.textContent = "重新加载";
  btn.style.cssText =
    "border:none;border-radius:13px;padding:10px 22px;background:#ffc93c;color:#1b2a4a;font-weight:900;font-size:14px;cursor:pointer;";
  btn.addEventListener("click", () => window.location.reload());
  const meta = document.createElement("p");
  meta.textContent = formatBuildLabel();
  meta.style.cssText =
    "margin:16px 0 0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;font-weight:700;color:#9aa5bc;";
  card.append(heading, copy, btn, meta);
  wrap.append(card);
  root.append(wrap);
}

async function boot(root: HTMLElement) {
  try {
    const manifest = await apiClient.catalog();
    installCatalog(manifest);
    setPrintFaceLoader(async (format, ids) => {
      try {
        return await apiClient.lookupPrints(format, ids);
      } catch (error) {
        // A format advertised by this manifest may have been removed during publication.
        if (error instanceof ApiError && error.status === 404) throw new CatalogChanged();
        throw error;
      }
    });
    if (import.meta.env.VITE_CARD_ART_ROOT || import.meta.env.VITE_CARD_ART_BASE_URL)
      setCardArtResolver(catalogImage);
    const { App } = await import("./App");
    createRoot(root).render(
      <StrictMode>
        <ErrorBoundary>
          <App />
        </ErrorBoundary>
      </StrictMode>,
    );
  } catch {
    renderBootError(root);
  }
}
void boot(document.getElementById("root")!);
