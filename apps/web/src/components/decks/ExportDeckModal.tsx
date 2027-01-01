import { useEffect, useMemo, useState } from "react";
import type { DeckCardEntry, Format } from "@open-poke-dojo/cards/client";
import { encodeDeckShare } from "@open-poke-dojo/protocol/client";
import { Button, ModalDialog, UiIcon } from "@open-poke-dojo/ui";
import { catalogScope } from "../../services/catalog";
import { useDojoStore } from "../../services/dojoStore";
import { usePrintFaces } from "../../services/queries";
import { deckPrintIds, formatLabel } from "../../utils/deckHelpers";
import { defaultPublicFormat, formatDeckListText } from "../../utils/deckBuilderUtils";
import styles from "./ExportDeckModal.module.css";

export interface ExportDeckTarget {
  name: string;
  format: Format;
  cards: DeckCardEntry[];
}

function ExportBody({
  tab,
  opd2Code,
  textList,
  isTextLoading,
}: {
  tab: "opd2" | "text";
  opd2Code: string;
  textList: string;
  isTextLoading: boolean;
}) {
  if (tab === "opd2") {
    return opd2Code ? (
      <textarea
        readOnly
        className={`field-control field-control-compact field-control-muted ${styles.textarea}`}
        aria-label="卡组代码"
        rows={5}
        value={opd2Code}
        onFocus={(e) => e.currentTarget.select()}
      />
    ) : (
      <p className={styles.hint}>当前卡组内容无法生成 OPD2 分享代码。</p>
    );
  }
  if (isTextLoading) {
    return (
      <p role="status" className={styles.hint}>
        正在整理卡表文字…
      </p>
    );
  }
  return textList ? (
    <textarea
      readOnly
      className={`field-control field-control-compact field-control-muted ${styles.textareaMono}`}
      aria-label="文本卡表"
      rows={10}
      value={textList}
      onFocus={(e) => e.currentTarget.select()}
    />
  ) : (
    <p className={styles.hint}>当前卡组暂无可导出的赛制内卡牌。</p>
  );
}

export function ExportDeckModal({
  deck,
  onClose,
}: {
  deck: ExportDeckTarget | null;
  onClose: () => void;
}) {
  const showToast = useDojoStore((s) => s.showToast);
  const [tab, setTab] = useState<"opd2" | "text">("opd2");

  const ids = useMemo(() => (deck ? deckPrintIds(deck.cards) : []), [deck]);
  const faces = usePrintFaces(
    deck?.format ?? defaultPublicFormat(),
    ids,
    Boolean(deck && ids.length > 0),
  );

  useEffect(() => {
    if (deck) setTab("opd2");
  }, [deck]);

  const opd2Code = useMemo(() => {
    if (!deck) return "";
    try {
      return encodeDeckShare({ ...catalogScope(), format: deck.format, cards: deck.cards });
    } catch {
      return "";
    }
  }, [deck]);

  const textList = useMemo(() => {
    if (!deck || ids.length === 0 || (!faces.data && faces.isPending)) return "";
    return formatDeckListText(deck.cards, deck.format);
  }, [deck, ids.length, faces.data, faces.isPending]);

  if (!deck) return null;

  const activeValue = tab === "opd2" ? opd2Code : textList;
  const isTextLoading = tab === "text" && ids.length > 0 && faces.isPending;
  const canCopy = Boolean(activeValue) && !isTextLoading;
  const totalCount = deck.cards.reduce((s, c) => s + c.count, 0);

  const handleCopy = async () => {
    if (!canCopy) return;
    try {
      await navigator.clipboard.writeText(activeValue);
      onClose();
      showToast(tab === "opd2" ? "已复制卡组代码" : "已复制文本卡表");
    } catch {
      showToast("请选中内容手动复制");
    }
  };

  return (
    <ModalDialog
      portal
      size="md"
      ariaLabel="导出卡组"
      title={deck.name}
      subtitle={`${formatLabel(deck.format)} · ${totalCount} 张`}
      closeLabel="关闭导出"
      testId="export-deck-modal"
      onClose={onClose}
      footer={
        <Button intent="primary" fullWidth disabled={!canCopy} onClick={() => void handleCopy()}>
          <UiIcon name="copy" size={15} />
          {tab === "opd2" ? "复制代码" : "复制文本卡表"}
        </Button>
      }
    >
      <div className={styles.body}>
        <div className={styles.tabs} role="tablist" aria-label="导出格式">
          {(
            [
              ["opd2", "OPD2 代码"],
              ["text", "文本卡表"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              data-testid={`export-tab-${id}`}
              className={tab === id ? "deck-subnav-tab is-active" : "deck-subnav-tab"}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <ExportBody
          tab={tab}
          opd2Code={opd2Code}
          textList={textList}
          isTextLoading={isTextLoading}
        />
      </div>
    </ModalDialog>
  );
}
