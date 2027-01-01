import { isCardPrintId } from "@open-poke-dojo/cards/print-id";
import { UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";

type FieldInspectHandler = (
  owner: "self" | "opp",
  slot: number,
  focusPrintId?: string,
  isToolPeek?: boolean,
) => void;

function inspectAtPoint(
  clientX: number,
  clientY: number,
  catalog: BattleCatalog,
  onZoomCard: (card: CardPresentation) => void,
  onInspectFieldEntity?: FieldInspectHandler,
  allowPassthrough = false,
): boolean {
  const under = document.elementsFromPoint(clientX, clientY);
  if (allowPassthrough) {
    const passthrough = under.find((el) =>
      el.matches(
        '.discard-stack, .lost-zone, [data-testid="mobile-battle-drawer-btn"], [data-testid="collapsed-detail-btn"], [data-testid="collapsed-log-btn"]',
      ),
    ) as HTMLElement | undefined;
    if (passthrough) {
      passthrough.click();
      return true;
    }
  }
  const fieldEl = under.find((el) => el.matches("[data-board-owner][data-board-slot]")) as
    HTMLElement | undefined;
  const cardEl = under.find((el) => el.matches(".mat [data-card-print-id]"));
  const printId = cardEl?.getAttribute("data-card-print-id") ?? undefined;
  if (fieldEl && onInspectFieldEntity) {
    const rawOwner = fieldEl.dataset.boardOwner;
    const rawSlot = fieldEl.dataset.boardSlot;
    const owner = rawOwner === "self" || rawOwner === "opp" ? rawOwner : null;
    const slot = rawSlot !== undefined && rawSlot !== "" ? Number(rawSlot) : Number.NaN;
    if (owner && Number.isSafeInteger(slot)) {
      const isToolPeek = under.some((el) => el.matches(".tool-peek"));
      onInspectFieldEntity(
        owner,
        slot,
        printId !== undefined && isCardPrintId(printId) ? printId : undefined,
        isToolPeek,
      );
      return true;
    }
  }
  const card = catalog[printId ?? ""];
  if (card) {
    onZoomCard(card);
    return true;
  }
  return false;
}

export function BattlePeekOverlay({
  isMobile,
  sidebarWidth,
  hideBar = false,
  peekSummary,
  fallbackSummary,
  catalog,
  onInspectFieldEntity,
  onZoomCard,
  onRestore,
}: {
  isMobile: boolean;
  sidebarWidth: number;
  hideBar?: boolean;
  peekSummary: string;
  fallbackSummary: string;
  catalog: BattleCatalog;
  onInspectFieldEntity?: FieldInspectHandler | undefined;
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
          inspectAtPoint(e.clientX, e.clientY, catalog, onZoomCard, onInspectFieldEntity, true);
        }}
        onContextMenu={(e) => {
          if (
            inspectAtPoint(e.clientX, e.clientY, catalog, onZoomCard, onInspectFieldEntity, false)
          ) {
            e.preventDefault();
          }
        }}
      />
      {!hideBar && (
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
      )}
    </>
  );
}
