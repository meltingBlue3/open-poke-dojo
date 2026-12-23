import { useEffect } from "react";
import type { PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import { usePrintFaces } from "../services/queries";
import { useDojoStore } from "../services/dojoStore";
import { formatLabel } from "../utils/deckHelpers";
import { CatalogRecovery } from "./CatalogRecovery";
import { CatalogPrintDetail } from "./CatalogPrintDetail";

export function CatalogSelection({
  row,
  format,
  onClose,
}: {
  row: PublicCatalogBrowseRow;
  format: string;
  onClose: () => void;
}) {
  const playable = row.availability === "playable";
  const faces = usePrintFaces(format, [row.printId], playable);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const face = faces.data?.[row.printId];
  useEffect(() => {
    if (playable && face) {
      setZoomCard(face);
      onClose();
    }
  }, [face, onClose, playable, setZoomCard]);
  if (!playable)
    return <CatalogPrintDetail row={row} formatName={formatLabel(format)} onClose={onClose} />;
  if (face) return null;
  return (
    <div role={faces.isError || faces.data ? "alert" : "status"}>
      {faces.isError ? (
        <CatalogRecovery error={faces.error} retry={() => void faces.refetch()} />
      ) : faces.data ? (
        "此印刷的生效资料暂不可用。"
      ) : (
        "正在加载生效资料…"
      )}
      <button type="button" className="btn btn-line btn-sm" onClick={onClose}>
        关闭
      </button>
    </div>
  );
}
