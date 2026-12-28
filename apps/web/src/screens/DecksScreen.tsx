import "../components/builder/deckWorkbench.css";
import { useMemo, useState } from "react";
import { UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore, type UserDeck } from "../services/dojoStore";
import { useDecksQuery } from "../services/queries";
import { checkDeckLegality } from "../utils/deckHelpers";
import { EmptyState } from "../components/EmptyState";
import { FormatPicker } from "../components/FormatPicker";
import { ImportDeckModal } from "../components/ImportDeckModal";
import { DeckCenterSubNav } from "../components/decks/DeckCenterSubNav";
import { DeckCardTile } from "../components/decks/DeckCardTile";
import { ExportDeckModal, type ExportDeckTarget } from "../components/decks/ExportDeckModal";
import { ConfirmDeleteDeckModal } from "../components/decks/ConfirmDeleteDeckModal";

export { DeckCenterSubNav } from "../components/decks/DeckCenterSubNav";

type DeckListSort = "recent" | "name" | "legal" | "count";

function DeckEmptyIllustration() {
  return (
    <svg width="64" height="54" viewBox="0 0 64 54" fill="none">
      <rect
        x="8"
        y="11"
        width="28"
        height="38"
        rx="5"
        transform="rotate(-10 8 11)"
        stroke="#94a8c6"
        strokeWidth="1.8"
        strokeDasharray="4 3"
        fill="#f2f6fc"
      />
      <rect
        x="28"
        y="6"
        width="28"
        height="38"
        rx="5"
        transform="rotate(10 28 6)"
        stroke="#94a8c6"
        strokeWidth="1.8"
        strokeDasharray="4 3"
        fill="#f2f6fc"
      />
      <rect
        x="18"
        y="6"
        width="28"
        height="38"
        rx="5"
        stroke="#1b2a4a"
        strokeWidth="2"
        fill="#ffffff"
      />
      <path d="M32 19v12M26 25h12" stroke="#2f80ed" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function sortDecks(decks: readonly UserDeck[], sortBy: DeckListSort, defaultDeckId: string) {
  const list = [...decks];
  if (sortBy === "recent") return list;
  if (sortBy === "name") {
    return list.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  }
  if (sortBy === "count") {
    const count = (d: UserDeck) => d.cards.reduce((s, c) => s + c.count, 0);
    return list.sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name, "zh-CN"));
  }
  return list.sort((a, b) => {
    const aActive = a.id === defaultDeckId ? 1 : 0;
    const bActive = b.id === defaultDeckId ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    const aLegal = checkDeckLegality(a.cards, a.format).legal ? 1 : 0;
    const bLegal = checkDeckLegality(b.cards, b.format).legal ? 1 : 0;
    return bLegal - aLegal || a.name.localeCompare(b.name, "zh-CN");
  });
}

export function DecksScreen() {
  const defaultDeckId = useDojoStore((s) => s.account.defaultDeckId);
  const startNewDeckDraft = useDojoStore((s) => s.startNewDeckDraft);
  const deleteDeck = useDojoStore((s) => s.deleteDeck);
  const showToast = useDojoStore((s) => s.showToast);

  const { data: decks } = useDecksQuery();
  const [exportTarget, setExportTarget] = useState<ExportDeckTarget | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserDeck | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [search, setSearch] = useState("");
  const [formatFilter, setFormatFilter] = useState("");
  const [sortBy, setSortBy] = useState<DeckListSort>("recent");

  const visibleDecks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = decks.filter((deck) => {
      if (formatFilter && deck.format !== formatFilter) return false;
      if (q && !deck.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return sortDecks(filtered, sortBy, defaultDeckId);
  }, [decks, search, formatFilter, sortBy, defaultDeckId]);

  const hasFilters = Boolean(search.trim() || formatFilter);

  const handleCreateNew = () => {
    startNewDeckDraft(formatFilter || undefined);
  };

  return (
    <div className="decks-page">
      <header className="decks-header">
        <DeckCenterSubNav active="decks" />
        <div className="decks-header-actions">
          <button
            type="button"
            className="btn btn-line btn-sm"
            data-testid="import-deck-open-btn"
            onClick={() => setImportOpen(true)}
          >
            <UiIcon name="import" size={15} />
            导入代码
          </button>
          <button
            type="button"
            className="btn btn-y btn-sm"
            data-testid="create-deck-btn"
            onClick={handleCreateNew}
          >
            <UiIcon name="plus" size={15} />
            新建卡组
          </button>
        </div>
      </header>

      {decks.length > 0 && (
        <div className="decks-toolbar" data-testid="decks-toolbar">
          <div className="decks-search-wrap">
            <UiIcon name="search" size={15} className="decks-search-icon" />
            <input
              type="search"
              className="field-control field-control-compact decks-search-input"
              aria-label="搜索我的卡组"
              placeholder="搜索我的卡组…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <FormatPicker
            prefix="decks-format"
            value={formatFilter}
            onChange={setFormatFilter}
            allowAll
            compact
            showCaption={false}
            ariaLabel="按赛制筛选卡组"
          />
          <div className="decks-sort-pills" role="group" aria-label="排序方式">
            {(
              [
                { id: "recent", label: "默认" },
                { id: "legal", label: "合法优先" },
                { id: "count", label: "张数" },
                { id: "name", label: "名称" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={sortBy === opt.id}
                className={sortBy === opt.id ? "deck-chip-btn is-active" : "deck-chip-btn"}
                onClick={() => setSortBy(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {decks.length === 0 ? (
        <EmptyState
          testId="decks-empty-state"
          illustration={<DeckEmptyIllustration />}
          title="还没有保存的卡组"
          description="从零构筑你的第一套 60 张卡组，或粘贴卡表或 OPD2 代码一键导入。"
          actions={[
            {
              label: "新建卡组",
              icon: "plus",
              testId: "decks-empty-create-btn",
              onClick: handleCreateNew,
            },
            {
              label: "导入代码",
              variant: "secondary",
              icon: "import",
              testId: "decks-empty-import-btn",
              onClick: () => setImportOpen(true),
            },
          ]}
        />
      ) : visibleDecks.length === 0 ? (
        <EmptyState
          compact
          testId="decks-filter-empty-state"
          icon="search"
          title="没有符合条件的卡组"
          description="尝试修改搜索关键词或切换赛制筛选。"
          actions={
            hasFilters
              ? [
                  {
                    label: "清除筛选",
                    variant: "secondary",
                    onClick: () => {
                      setSearch("");
                      setFormatFilter("");
                    },
                  },
                ]
              : undefined
          }
        />
      ) : (
        <div className="decks-grid">
          {visibleDecks.map((deck) => (
            <DeckCardTile
              key={deck.id}
              deck={deck}
              isActive={deck.id === defaultDeckId}
              onExport={setExportTarget}
              onRequestDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      <ExportDeckModal deck={exportTarget} onClose={() => setExportTarget(null)} />
      <ConfirmDeleteDeckModal
        deck={deleteTarget}
        isActive={deleteTarget?.id === defaultDeckId}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget) return;
          const deletedName = deleteTarget.name;
          deleteDeck(deleteTarget.id);
          setDeleteTarget(null);
          showToast(`已删除「${deletedName}」`);
        }}
      />
      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
