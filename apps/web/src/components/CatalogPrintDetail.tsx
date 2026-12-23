import { useEffect, useRef } from "react";
import type { PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import { CatalogPrintArt, printCategoryLabel } from "./CatalogPrintTile";

export function CatalogPrintDetail({
  row,
  formatName,
  onClose,
}: {
  row: PublicCatalogBrowseRow;
  formatName: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      className="print-detail"
      ref={ref}
      aria-labelledby="print-detail-name"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="print-detail-body">
        <header>
          <div>
            <small>图鉴 · 印刷详情</small>
            <h2 id="print-detail-name">{row.name}</h2>
          </div>
          <button type="button" className="btn btn-line btn-sm" autoFocus onClick={onClose}>
            关闭
          </button>
        </header>
        <div className="print-detail-art">
          <CatalogPrintArt row={row} large />
        </div>
        <dl>
          {[
            ["印刷 ID", String(row.printId)],
            ["分类", printCategoryLabel[row.category]],
            [
              "商品 / 编号",
              [row.setCode, row.collectorNumber].filter(Boolean).join(" · ") || "未收录",
            ],
            ["赛制标记", row.mark || "未收录"],
            [
              "实体赛资格",
              { legal: "可使用", illegal: "不可使用", unknown: "尚未核定" }[row.eligibility],
            ],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p>仅图鉴：此印刷未在「{formatName}」启用，不能用于该练习赛制。图鉴收录不代表赛事资格。</p>
      </div>
    </dialog>
  );
}
