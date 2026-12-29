import { useEffect, useRef, useState } from "react";
import type { Format } from "@open-poke-dojo/cards/client";
import { UiIcon } from "@open-poke-dojo/ui";
import { MAX_DECK_NAME_LENGTH } from "../../utils/deckBuilderUtils";
import { FormatPicker } from "../FormatPicker";
import { CatalogRecovery } from "../CatalogRecovery";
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

function BuilderLegality({ model }: { model: BuilderModel }) {
  const { facesReady, deckFaces, legality, breakdown } = model;
  if (!facesReady && deckFaces.isError)
    return <CatalogRecovery error={deckFaces.error} retry={() => void deckFaces.refetch()} />;

  const tone = !facesReady ? "pill-blue" : legality.legal ? "pill-ok" : "pill-err";
  return (
    <span className={`pill ${tone}`} data-testid="builder-legality-status" role="status">
      {facesReady && <UiIcon name={legality.legal ? "check" : "alert-circle"} size={12} />}
      {!facesReady ? "核对中" : legality.legal ? "合法" : "需调整"} · {breakdown.total}/60 张
    </span>
  );
}

export function BuilderHeader({ model }: { model: BuilderModel }) {
  const { deck, isUnsavedDraft, switchingFormat, switchFormat, setRoute, clearNewDeckDraft } =
    model;

  const handleBack = () => {
    if (isUnsavedDraft) clearNewDeckDraft();
    setRoute("decks");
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
        <BuilderNameField model={model} />
        <BuilderSyncBadge model={model} />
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

        <BuilderLegality model={model} />
        <button
          type="button"
          className="btn btn-y btn-sm builder-test-hand"
          data-testid="open-test-hand-btn"
          disabled={!model.facesReady || !model.legality.legal}
          onClick={() => model.openTestHand()}
        >
          <UiIcon name="shuffle" size={14} />
          起手试抽
        </button>
      </div>
    </header>
  );
}
