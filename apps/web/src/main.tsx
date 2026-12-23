import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setCardArtResolver } from "@open-poke-dojo/ui";
import { ApiError, apiClient } from "./services/apiClient";
import { CatalogChanged, installCatalog, setPrintFaceLoader } from "./services/catalog";
import { catalogImage } from "./cardImages";
import "./index.css";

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
        <App />
      </StrictMode>,
    );
  } catch {
    root.textContent = "无法加载卡牌目录，请检查服务连接后刷新页面。";
  }
}
void boot(document.getElementById("root")!);
