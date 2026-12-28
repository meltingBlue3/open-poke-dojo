import { useEffect, useRef, useState } from "react";
import type { Format } from "@open-poke-dojo/cards/client";
import { UiIcon } from "@open-poke-dojo/ui";
import { MAX_DECK_NAME_LENGTH } from "../../utils/deckBuilderUtils";
import { FormatPicker } from "../FormatPicker";
import { BuilderDeckSwitcher } from "./BuilderDeckSwitcher";
import { BuilderMoreMenu } from "./BuilderMoreMenu";
import type { BuilderModel } from "./useDeckBuilderState";

function BuilderSyncBadge({ model }: { model: BuilderModel }) {
  const { isUnsavedDraft, deckSyncStatus, deckSyncError, refreshDecks } = model;
  if (isUnsavedDraft) {
    return (
      <span className="pill builder-sync-pill is-draft" data-testid="builder-sync-status">
        未保存草稿
      </span>
    );
  }
  if (deckSyncStatus === "saving") {
    return (
      <span
        className="pill pill-blue builder-sync-pill"
        role="status"
        data-testid="builder-sync-status"
      >
        保存中…
      </span>
    );
  }
  if (deckSyncStatus === "error") {
    return (
      <button
        type="button"
        className="pill pill-err builder-sync-pill builder-sync-retry"
        data-testid="builder-sync-status"
        title={deckSyncError ?? "点击重新同步"}
        onClick={() => void refreshDecks()}
      >
        <UiIcon name="alert-circle" size={12} />
        同步失败 · 重试
      </button>
    );
  }
  return (
    <span className="pill pill-ok builder-sync-pill" data-testid="builder-sync-status">
      <UiIcon name="check" size={12} />
      已同步
    </span>
  );
}

function BuilderNameField({ model }: { model: BuilderModel }) {
  const { deck, commitDeckName } = model;
  const [draftName, setDraftName] = useState(deck.name);
  const [nameError, setNameError] = useState(false);
  const composingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  const commitRef = useRef(commitDeckName);
  commitRef.current = commitDeckName;

  useEffect(() => {
    setDraftName(deck.name);
    setNameError(false);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [deck.id, deck.name]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const scheduleSave = (value: string) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    const trimmed = value.trim();
    if (!trimmed) {
      setNameError(true);
      return;
    }
    setNameError(false);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      commitRef.current(value);
    }, 550);
  };

  const commitNow = (value: string) => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!commitRef.current(value)) {
      setDraftName(deck.name);
      setNameError(false);
    } else {
      setNameError(false);
    }
  };

  return (
    <div className="builder-name-field">
      <input
        type="text"
        className={`field-control field-control-strong builder-name-input${nameError ? " is-invalid" : ""}`}
        data-testid="builder-deck-name-input"
        aria-label="卡组名称"
        aria-invalid={nameError}
        placeholder="输入卡组名称"
        maxLength={MAX_DECK_NAME_LENGTH}
        value={draftName}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          composingRef.current = false;
          const next = e.currentTarget.value;
          setDraftName(next);
          scheduleSave(next);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setDraftName(next);
          if (!composingRef.current) scheduleSave(next);
        }}
        onBlur={(e) => commitNow(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !composingRef.current) {
            commitNow(e.currentTarget.value);
            e.currentTarget.blur();
          } else if (e.key === "Escape") {
            setDraftName(deck.name);
            setNameError(false);
            e.currentTarget.blur();
          }
        }}
      />
      {nameError && (
        <span className="builder-name-hint" role="alert">
          名称不能为空（最多 64 字）
        </span>
      )}
    </div>
  );
}

export function BuilderHeader({ model }: { model: BuilderModel }) {
  const {
    account,
    deck,
    isUnsavedDraft,
    legality,
    switchingFormat,
    switchFormat,
    setRoute,
    clearNewDeckDraft,
    updateProfile,
    openLobbyWithMode,
    showToast,
    setExportOpen,
  } = model;

  const isActive = !isUnsavedDraft && deck.id === account.defaultDeckId;

  const handleBack = () => {
    if (isUnsavedDraft) clearNewDeckDraft();
    setRoute("decks");
  };

  const handleGoBattle = () => {
    if (isUnsavedDraft || !legality.legal) return;
    if (!isActive) updateProfile({ defaultDeckId: deck.id });
    openLobbyWithMode("online_matchmaking");
  };

  return (
    <header className="builder-header" data-testid="builder-header">
      <div className="builder-header-left">
        <button
          type="button"
          className="btn btn-line btn-sm builder-back-btn"
          data-testid="builder-back-btn"
          aria-label="返回我的卡组"
          onClick={handleBack}
        >
          <UiIcon name="arrow-left" size={15} />
          <span>我的卡组</span>
        </button>
        <BuilderDeckSwitcher model={model} />
        <BuilderNameField model={model} />
      </div>

      <div className="builder-header-right">
        <div className="builder-format-wrap">
          <FormatPicker
            prefix="builder-format"
            value={deck.format}
            disabled={switchingFormat}
            compact
            showCaption={false}
            ariaLabel="卡组赛制"
            onChange={(next) => void switchFormat(next as Format)}
          />
          {switchingFormat && (
            <span className="builder-format-loading" role="status">
              切换中…
            </span>
          )}
        </div>

        <BuilderSyncBadge model={model} />

        {!isUnsavedDraft && (
          <button
            type="button"
            className="btn btn-ghost btn-sm builder-active-btn"
            data-testid="builder-set-active-btn"
            disabled={isActive}
            onClick={() => {
              updateProfile({ defaultDeckId: deck.id });
              showToast(`已将「${deck.name}」设为主力卡组`);
            }}
          >
            {isActive ? "已出战" : "设为出战"}
          </button>
        )}

        {!isUnsavedDraft && legality.legal && (
          <button
            type="button"
            className="btn btn-y btn-sm builder-battle-btn"
            data-testid="builder-goto-play-btn"
            onClick={handleGoBattle}
          >
            <UiIcon name="swords" size={14} />
            去对战
          </button>
        )}

        {!isUnsavedDraft && deck.cards.length > 0 && (
          <button
            type="button"
            className="btn btn-line btn-sm builder-export-btn"
            data-testid="builder-export-btn"
            title="导出代码或文本卡表"
            onClick={() => setExportOpen(true)}
          >
            <UiIcon name="export" size={14} />
            <span>导出</span>
          </button>
        )}

        <BuilderMoreMenu model={model} />
      </div>
    </header>
  );
}
