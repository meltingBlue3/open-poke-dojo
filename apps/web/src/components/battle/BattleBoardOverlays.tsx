import { renderBoardGuideBanner } from "./overlays/BoardGuideBanner";
import { useOverlayAnchors } from "./overlays/overlayAnchor";
import { renderRetreatEnergyStrip } from "./overlays/RetreatEnergyStrip";
import { renderTransferOverlay } from "./overlays/TransferOverlay";
import { renderFieldContextPopover } from "./overlays/FieldContextPopover";
import { renderMultiActionBubble } from "./overlays/MultiActionBubble";
import { renderOpponentSpotlight } from "./overlays/OpponentSpotlight";
import type { BattleBoardOverlaysProps } from "./overlays/overlayTypes";
export type { BoardGuideBannerProps, BattleBoardOverlaysProps } from "./overlays/overlayTypes";
export { renderBoardGuideBanner } from "./overlays/BoardGuideBanner";

export function BattleBoardOverlays(props: BattleBoardOverlaysProps) {
  const { coords, resolvedToSlot } = useOverlayAnchors(props);
  const desktopGuideBanner = props.isMobile ? null : renderBoardGuideBanner(props);
  return (
    <>
      {desktopGuideBanner}
      {renderOpponentSpotlight(props)}
      {renderRetreatEnergyStrip(props)}
      {renderTransferOverlay(props, coords, resolvedToSlot)}
      {renderFieldContextPopover(props, coords)}
      {renderMultiActionBubble(props, coords)}
    </>
  );
}
