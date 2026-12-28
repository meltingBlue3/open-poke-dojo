import { useState, type CSSProperties } from "react";
import type { PublicCatalogBrowseRow, PublicCatalogPage } from "@open-poke-dojo/protocol/client";
import { getAttributeMeta } from "@open-poke-dojo/ui";
import { imageUrl } from "../cardImages";

export const printCategoryLabel = {
  pokemon: "宝可梦",
  trainer: "训练家",
  energy: "能量",
  unknown: "类型待确认",
} as const;

export function CatalogPrintArt({
  row,
  large = false,
}: {
  row: PublicCatalogBrowseRow;
  large?: boolean;
}) {
  const url = row.artPrintId === null ? null : imageUrl(row.artPrintId ?? row.printId, !large);
  const [failed, setFailed] = useState<string | null>(null);
  const fallbackBg = row.attribute ? getAttributeMeta(row.attribute).lightHex : "var(--surface2)";
  return url && failed !== url ? (
    <img
      src={url}
      alt=""
      className="print-art-img"
      loading={large ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(url)}
      draggable={false}
    />
  ) : (
    <span className="print-fallback" style={{ "--print-fallback-bg": fallbackBg } as CSSProperties}>
      <small>{printCategoryLabel[row.category]}</small>
      <b>{row.name}</b>
      <small>
        {[row.setCode, row.collectorNumber].filter(Boolean).join(" · ") || "#" + row.printId}
      </small>
    </span>
  );
}

/** A catalog record isn't a playable definition. Never manufacture a CardFace to render search results. */
export function CatalogPrintTile({
  row,
  onOpen,
  showAvailability = true,
}: {
  row: PublicCatalogBrowseRow;
  onOpen: () => void;
  showAvailability?: boolean;
}) {
  const isCatalogOnly = row.availability !== "playable";
  const printCode = [row.setCode, row.collectorNumber].filter(Boolean).join(" ");
  return (
    <button
      type="button"
      className={isCatalogOnly ? "print-tile is-catalog-only" : "print-tile"}
      data-card-print-id={row.printId}
      data-card-name={row.name}
      data-availability={row.availability}
      aria-label={row.name}
      onClick={onOpen}
    >
      <span className="print-tile-art">
        <CatalogPrintArt row={row} />
        {showAvailability && isCatalogOnly && <span className="print-tile-badge">仅图鉴</span>}
      </span>
      <span className="print-tile-meta">
        <span className="print-tile-name" title={row.name}>
          {row.name}
        </span>
        {printCode && (
          <span className="print-tile-code" title={printCode}>
            {printCode}
          </span>
        )}
      </span>
    </button>
  );
}

export function CatalogPager({
  prefix,
  index,
  page,
  previous,
  next,
}: {
  prefix: string;
  index: number;
  page?: PublicCatalogPage | undefined;
  previous: () => void;
  next: () => void;
}) {
  if (!page || (!page.nextCursor && index === 1)) return null;
  return (
    <nav className="print-pagination" aria-label="目录分页" data-testid={prefix + "-pagination"}>
      <button
        type="button"
        className="btn btn-line btn-sm"
        disabled={index === 1}
        onClick={previous}
      >
        上一页
      </button>
      <span className="print-pagination-index" aria-live="polite">
        第 {index} 页
      </span>
      <button
        type="button"
        className="btn btn-line btn-sm"
        disabled={!page.nextCursor}
        onClick={next}
      >
        下一页
      </button>
    </nav>
  );
}
