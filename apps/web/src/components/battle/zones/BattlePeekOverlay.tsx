import { UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";

export function BattlePeekOverlay({
  isMobile,
  sidebarWidth,
  peekSummary,
  fallbackSummary,
  catalog,
  onZoomCard,
  onRestore,
}: {
  isMobile: boolean;
  sidebarWidth: number;
  peekSummary: string;
  fallbackSummary: string;
  catalog: BattleCatalog;
  onZoomCard: (card: CardPresentation) => void;
  onRestore: () => void;
}) {
  return (
    <>
      <div
        className="peek-shield"
        data-testid="peek-shield"
        style={{ right: isMobile ? 0 : sidebarWidth }}
        onClick={(e) => {
          const under = document.elementsFromPoint(e.clientX, e.clientY);
          const passthrough = under.find((el) =>
            el.matches(
              '.discard-stack, .lost-zone, [data-testid="mobile-battle-drawer-btn"], [data-testid="collapsed-detail-btn"], [data-testid="collapsed-log-btn"]',
            ),
          ) as HTMLElement | undefined;
          if (passthrough) {
            passthrough.click();
            return;
          }
          const cardEl = under.find((el) => el.matches(".mat [data-card-print-id]"));
          const printId = Number(cardEl?.getAttribute("data-card-print-id"));
          const card = catalog[printId];
          if (card) onZoomCard(card);
        }}
      />
      <div
        className="peek-bar"
        data-testid="peek-bar"
        style={isMobile ? undefined : { left: `calc((100% - ${sidebarWidth}px) / 2)` }}
      >
        <UiIcon name="eye" size={14} />
        <b>{peekSummary || fallbackSummary}</b>
        <button
          type="button"
          className="peek-restore-btn"
          data-testid="peek-restore-btn"
          onClick={onRestore}
        >
          返回选择
        </button>
      </div>
    </>
  );
}
