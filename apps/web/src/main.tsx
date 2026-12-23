import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setCardArtResolver } from "@open-poke-dojo/ui";
import { apiClient } from "./services/apiClient";
import { installCatalog } from "./services/catalog";
import { catalogImage } from "./cardImages";
import "./index.css";

async function boot(root: HTMLElement) {
  try {
    const manifest = await apiClient.catalog();
    const scoped = await Promise.all(
      manifest.formats.map((format) => apiClient.formatCatalog(format)),
    );
    installCatalog(manifest, scoped);
    if (import.meta.env.VITE_CARD_ART_ROOT || import.meta.env.VITE_CARD_ART_BASE_URL)
      setCardArtResolver(catalogImage);
    const { App } = await import("./App");
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  } catch {
    root.textContent = "无法加载卡牌目录，请检查服务连接后刷新页面。";
  }
}
void boot(document.getElementById("root")!);
