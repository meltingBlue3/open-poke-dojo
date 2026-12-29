import { useRef } from "react";
import styles from "./BuilderSave.module.css";
import type { Format } from "@open-poke-dojo/cards/client";
import { UiIcon } from "@open-poke-dojo/ui";
import { MAX_DECK_NAME_LENGTH } from "../../utils/deckBuilderUtils";
import { FormatPicker } from "../FormatPicker";
import { CatalogRecovery } from "../CatalogRecovery";
import type { BuilderModel } from "./useDeckBuilderState";

function BuilderNameField({ model }: { model: BuilderModel }) {
  const { deck, patch } = model;
  const previous = useRef(deck.name);
  return (
    <div className="builder-name-field">
      <input
        type="text"
        className="field-control field-control-strong builder-name-input"
        data-testid="builder-deck-name-input"
        aria-label="卡组名称"
        aria-invalid={!deck.name.trim()}
        placeholder="输入卡组名称"
        maxLength={MAX_DECK_NAME_LENGTH}
        value={deck.name}
        disabled={model.saving}
        onFocus={() => {
          previous.current = deck.name;
        }}
        onChange={(event) => patch({ name: event.target.value })}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") patch({ name: previous.current });
          if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
        }}
      />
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
  const { deck, switchingFormat, switchFormat, setRoute, returnRoute } = model;
  const back = returnRoute === "play" ? "对战大厅" : returnRoute === "home" ? "主页" : "我的卡组";
  const excess = model.breakdown.total - 60;
  const message =
    model.saveError ||
    (!deck.name.trim()
      ? "请输入卡组名称"
      : excess > 0
        ? "超出 " + excess + " 张，移除后即可保存"
        : "");
  return (
    <header className="builder-header" data-testid="builder-header">
      <div className="builder-header-left">
        <button
          type="button"
          className="btn btn-line btn-sm builder-back-btn"
          data-testid="builder-back-btn"
          aria-label={"返回" + back}
          onClick={() => setRoute(returnRoute ?? "decks")}
        >
          <UiIcon name="arrow-left" size={15} />
          <span>{back}</span>
        </button>
        <BuilderNameField model={model} />
        <button
          type="button"
          className={model.dirty ? "btn btn-navy btn-sm" : "btn btn-line btn-sm"}
          data-testid="builder-save-btn"
          disabled={!model.canSave}
          onClick={() => void model.save()}
        >
          {model.saving ? "保存中…" : "保存卡组"}
        </button>
      </div>

      <div className="builder-header-right">
        <div className="builder-format-wrap">
          <FormatPicker
            prefix="builder-format"
            value={deck.format}
            disabled={switchingFormat || model.saving}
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
          disabled={model.busy || !model.facesReady || !model.legality.legal}
          onClick={() => model.openTestHand()}
        >
          <UiIcon name="shuffle" size={14} />
          起手试抽
        </button>
      </div>
      {message && (
        <p className={styles.error} role="alert">
          {message}
        </p>
      )}
    </header>
  );
}
