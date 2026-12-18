import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { catalogImage } from "./cardImages";
import { setCardArtResolver } from "@open-poke-dojo/ui";
import "./index.css";
import { App } from "./App";

if (import.meta.env.VITE_CARD_ART_ROOT || import.meta.env.VITE_CARD_ART_BASE_URL) {
  setCardArtResolver(catalogImage);
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
