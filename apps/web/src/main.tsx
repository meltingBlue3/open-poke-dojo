import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setCardArtBaseUrl } from "@open-poke-dojo/ui";
import "./index.css";
import { App } from "./App";

const envArtBase = import.meta.env.VITE_CARD_ART_BASE_URL as string | undefined;
if (envArtBase) {
  setCardArtBaseUrl(envArtBase);
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
