import { useMemo, useRef, useState } from "react";
import { AnchoredPopover, CardBackSvg, UiIcon } from "@open-poke-dojo/ui";
import type { CardCatalogEntry } from "@open-poke-dojo/cards/client";
import type { UserDeck } from "../../services/dojoStore";
import { useDojoStore } from "../../services/dojoStore";
import { usePrintFaces } from "../../services/queries";
import {
  checkDeckLegality,
  deckPrintIds,
  formatLabel,
  getDeckBreakdown,
} from "../../utils/deckHelpers";
import { ShowcaseFan } from "../ShowcaseFan";
import { DeckCompositionBar } from "../DeckCompositionBar";
import type { ExportDeckTarget } from "./ExportDeckModal";

export interface DeckCardTileProps {
  deck: UserDeck;
  isActive: boolean;
  onExport: (target: ExportDeckTarget) => void;
  onRequestDelete: (deck: UserDeck) => void;
}

function DeckCardCover({
  ready,
  pending,
  isError,
  coverCards,
  totalCount,
  legal,
  isActive,
  cardBackId,
  onRetry,
  onOpen,
  onZoom,
}: {
  ready: boolean;
  pending: boolean;
  isError: boolean;
  coverCards: CardCatalogEntry[];
  totalCount: number;
  legal: boolean;
  isActive: boolean;
  cardBackId: ReturnType<typeof useDojoStore.getState>["account"]["cosmetics"]["cardBackId"];
  onRetry: () => void;
  onOpen: () => void;
  onZoom: (card: CardCatalogEntry) => void;
}) {
  return (
    <div className="dk-cover-wrap">
      {!ready && pending ? (
        <div className="dk-top dk-top-skeleton" aria-busy="true">
          <span className="dk-skeleton-copy">正在加载卡面…</span>
        </div>
      ) : isError ? (
        <div className="dk-top dk-top-error" role="alert">
          <span>卡面加载失败</span>
          <button type="button" className="btn btn-line btn-xs" onClick={onRetry}>
            重试
          </button>
        </div>
      ) : coverCards.length > 0 ? (
        <ShowcaseFan cards={coverCards} variant="dk" onZoom={onZoom} />
      ) : (
        <div className="dk-top colorless dk-top-empty" onClick={onOpen}>
          <CardBackSvg backId={cardBackId} width={64} />
        </div>
      )}
      {isActive && <span className="pill pill-ok dk-badge-tl">出战中</span>}
      <span
        className={!ready || legal ? "pill pill-dark dk-badge-tr" : "pill pill-err dk-badge-tr"}
      >
        {totalCount}/60
      </span>
    </div>
  );
}

function DeckCardIssueRow({ deckId, reasons }: { deckId: string; reasons: string[] }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  if (reasons.length === 0) return null;
  return (
    <div className="dk-issue-row">
      <button
        ref={btnRef}
        type="button"
        className="dk-issue-trigger"
        data-testid={`deck-issues-${deckId}`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <UiIcon name="alert-circle" size={13} />
        <span className="dk-issue-text">{reasons[0]}</span>
        {reasons.length > 1 && <small>+{reasons.length - 1}</small>}
      </button>
      <AnchoredPopover
        open={open}
        anchorRef={btnRef}
        onClose={() => setOpen(false)}
        ariaLabel="卡组合法性详情"
        align="start"
        matchAnchorWidth={false}
        className="dk-issue-popover"
        zIndex="var(--z-dropdown)"
      >
        <strong>需调整项（{reasons.length}）</strong>
        <ul>
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </AnchoredPopover>
    </div>
  );
}

function DeckCardMoreMenu({
  deck,
  onDuplicate,
  onExport,
  onDelete,
}: {
  deck: UserDeck;
  onDuplicate: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="btn btn-line btn-sm dk-more-btn"
        title="更多操作"
        aria-label="更多操作"
        aria-expanded={open}
        data-testid={`deck-more-${deck.id}`}
        onClick={() => setOpen((v) => !v)}
      >
        <UiIcon name="more-horizontal" size={15} />
      </button>
      <AnchoredPopover
        open={open}
        anchorRef={btnRef}
        onClose={() => setOpen(false)}
        ariaLabel="卡组操作菜单"
        role="menu"
        align="end"
        matchAnchorWidth={false}
        className="dk-action-menu"
        zIndex="var(--z-dropdown)"
      >
        <button
          type="button"
          role="menuitem"
          className="dk-menu-item"
          data-testid={`duplicate-deck-${deck.id}`}
          onClick={() => {
            setOpen(false);
            onDuplicate();
          }}
        >
          <UiIcon name="duplicate" size={14} />
          复制卡组
        </button>
        <button
          type="button"
          role="menuitem"
          className="dk-menu-item"
          data-testid={`export-deck-${deck.id}`}
          onClick={() => {
            setOpen(false);
            onExport();
          }}
        >
          <UiIcon name="export" size={14} />
          导出代码 / 卡表
        </button>
        <div className="dk-menu-sep" role="separator" />
        <button
          type="button"
          role="menuitem"
          className="dk-menu-item is-danger"
          data-testid={`delete-deck-${deck.id}`}
          onClick={() => {
            setOpen(false);
            onDelete();
          }}
        >
          <UiIcon name="trash" size={14} />
          删除卡组
        </button>
      </AnchoredPopover>
    </>
  );
}

export function DeckCardTile({ deck, isActive, onExport, onRequestDelete }: DeckCardTileProps) {
  const cardBackId = useDojoStore((s) => s.account.cosmetics.cardBackId);
  const setRoute = useDojoStore((s) => s.setRoute);
  const setEditingDeckId = useDojoStore((s) => s.setEditingDeckId);
  const duplicateDeck = useDojoStore((s) => s.duplicateDeck);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const showToast = useDojoStore((s) => s.showToast);

  const ids = useMemo(() => deckPrintIds(deck.cards), [deck.cards]);
  const faces = usePrintFaces(deck.format, ids, ids.length > 0);
  const totalCount = useMemo(() => deck.cards.reduce((s, c) => s + c.count, 0), [deck.cards]);
  const ready = ids.length === 0 || (Boolean(faces.data) && !faces.isError);
  const info = useMemo(
    () => (ready ? getDeckBreakdown(deck.cards, deck.format) : null),
    [ready, deck.cards, deck.format],
  );
  const leg = useMemo(
    () => (ready ? checkDeckLegality(deck.cards, deck.format) : null),
    [ready, deck.cards, deck.format],
  );

  const openEditor = () => {
    setEditingDeckId(deck.id);
    setRoute("builder");
  };

  return (
    <article className={`dk-tile ${isActive ? "is-act" : ""}`} data-testid={`deck-card-${deck.id}`}>
      <DeckCardCover
        ready={ready}
        pending={faces.isPending}
        isError={faces.isError}
        coverCards={info?.coverCards ?? []}
        totalCount={totalCount}
        legal={Boolean(leg?.legal)}
        isActive={isActive}
        cardBackId={cardBackId}
        onRetry={() => void faces.refetch()}
        onOpen={openEditor}
        onZoom={setZoomCard}
      />

      <div className="dk-head">
        <span className="dk-title-wrap">
          <i
            className="dk-accent-dot"
            style={{ backgroundColor: deck.accentHex }}
            aria-hidden="true"
          />
          <b title={deck.name}>{deck.name}</b>
        </span>
        <span className="pill">{formatLabel(deck.format)}</span>
      </div>

      {ready && info ? (
        <DeckCompositionBar
          pokemon={info.pokemon}
          trainer={info.trainer}
          energy={info.energy}
          total={info.total}
        />
      ) : (
        <div className="dk-comp-placeholder">
          <div className="dk-ratio" />
          <div className="dk-nums">
            <span>{faces.isError ? "暂无法读取构筑构成" : "正在核对卡牌构成…"}</span>
          </div>
        </div>
      )}

      {ready && leg && !leg.legal && <DeckCardIssueRow deckId={deck.id} reasons={leg.reasons} />}

      <div className="deck-actions">
        <button
          type="button"
          className="btn btn-navy btn-sm"
          data-testid={`edit-deck-${deck.id}`}
          onClick={openEditor}
        >
          编辑 / 试抽
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={isActive}
          onClick={() => {
            updateProfile({ defaultDeckId: deck.id });
            showToast(`已将「${deck.name}」设为主力卡组`);
          }}
        >
          {isActive ? "已出战" : "设为出战"}
        </button>
        <DeckCardMoreMenu
          deck={deck}
          onDuplicate={() => {
            duplicateDeck(deck.id);
            showToast("已复制卡组副本");
          }}
          onExport={() => onExport({ name: deck.name, format: deck.format, cards: deck.cards })}
          onDelete={() => onRequestDelete(deck)}
        />
      </div>
    </article>
  );
}
