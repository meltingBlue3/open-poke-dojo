import { useState } from "react";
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
  return url && failed !== url ? (
    <img
      src={url}
      alt=""
      loading={large ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(url)}
      draggable={false}
      style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
    />
  ) : (
    <span
      className="print-fallback"
      style={{
        backgroundColor: row.attribute
          ? getAttributeMeta(row.attribute).lightHex
          : "var(--surface2)",
      }}
    >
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
  return (
    <button
      type="button"
      className="print-tile"
      data-card-print-id={row.printId}
      data-card-name={row.name}
      data-availability={row.availability}
      aria-label={row.name}
      onClick={onOpen}
    >
      <span className="print-tile-art">
        <CatalogPrintArt row={row} />
      </span>
      <span className="print-tile-name" title={row.name}>
        {row.name}
      </span>
      {showAvailability && (
        <small className="print-tile-status">
          {row.availability === "playable" ? "此赛制可玩" : "仅图鉴"}
        </small>
      )}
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
      <span aria-live="polite">第 {index} 页</span>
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
