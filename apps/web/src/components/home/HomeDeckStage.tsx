import { CardBackSvg, EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import type { CardCatalogEntry } from "@open-poke-dojo/cards/client";
import type { UserDeck } from "../../services/dojoStore";
import { formatShortLabel, type DeckBreakdown } from "../../utils/deckHelpers";
import { ShowcaseFan, deckTheme } from "../ShowcaseFan";

export interface HomeDeckStageProps {
  activeDeck: UserDeck | null;
  breakdown: DeckBreakdown | null;
  activeDeckLegal: boolean;
  deckCount: number;
  cardBackId: string;
  onStartBattle: () => void;
  onEditDeck: (deckId: string) => void;
  onCreateDeck: () => void;
  onOpenImport: () => void;
  onOpenSwitchDeck: () => void;
  onZoomCard: (card: CardCatalogEntry) => void;
}

function EmptyDeckFan({ cardBackId }: { cardBackId: string }) {
  return (
    <div className="ds-fan-empty" aria-hidden="true">
      {(["c1", "c2", "c3"] as const).map((slot) => (
        <div key={slot} className={`ds-slot ${slot}`}>
          <CardBackSvg backId={cardBackId} width={118} />
        </div>
      ))}
    </div>
  );
}

function EmptyHomeDeckStage({
  cardBackId,
  onCreateDeck,
  onOpenImport,
}: {
  cardBackId: string;
  onCreateDeck: () => void;
  onOpenImport: () => void;
}) {
  return (
    <section data-testid="home-empty-decks-card" className="deck-stage empty-stage">
      <div className="ds-left">
        <div className="ds-tags">
          <span className="pill pill-dark">0 套卡组</span>
          <span className="pill pill-dark">全卡免费构筑</span>
        </div>
        <h2 className="ds-name">构筑你的第一套卡组</h2>
        <p className="ds-empty-sub">从全卡池自由挑卡，或粘贴卡表或 OPD2 代码立即导入。</p>
        <div className="ds-acts">
          <button
            type="button"
            className="btn btn-y"
            data-testid="home-create-deck-btn"
            onClick={onCreateDeck}
          >
            <UiIcon name="plus" size={15} />
            新建卡组
          </button>
          <button
            type="button"
            className="ds-ghost"
            data-testid="home-import-deck-btn"
            onClick={onOpenImport}
          >
            <UiIcon name="import" size={15} />
            导入代码
          </button>
        </div>
      </div>
      <EmptyDeckFan cardBackId={cardBackId} />
    </section>
  );
}

export function HomeDeckStage({
  activeDeck,
  breakdown,
  activeDeckLegal,
  deckCount,
  cardBackId,
  onStartBattle,
  onEditDeck,
  onCreateDeck,
  onOpenImport,
  onOpenSwitchDeck,
  onZoomCard,
}: HomeDeckStageProps) {
  if (!activeDeck || !breakdown) {
    return (
      <EmptyHomeDeckStage
        cardBackId={cardBackId}
        onCreateDeck={onCreateDeck}
        onOpenImport={onOpenImport}
      />
    );
  }

  return (
    <section
      className={`deck-stage ${breakdown.coverCards.length > 0 ? deckTheme(breakdown.coverCards) : "empty-stage"}`}
    >
      <div className="ds-left">
        <div className="ds-tags">
          <EnergyIcon
            code={breakdown.total > 0 ? (breakdown.coverCards[0]?.attribute ?? 11) : 11}
            size={22}
          />
          <span className="pill pill-dark">{breakdown.total}/60</span>
          <span className="pill pill-dark">{formatShortLabel(activeDeck.format)}</span>
          {!activeDeckLegal && (
            <span className="pill pill-dark">{breakdown.total < 60 ? "草稿" : "需调整"}</span>
          )}
        </div>
        <h2 className="ds-name">{activeDeck.name}</h2>
        <div className="ds-acts">
          {activeDeckLegal ? (
            <>
              <button
                type="button"
                className="btn btn-y"
                data-testid="home-goto-play-btn"
                onClick={onStartBattle}
              >
                开始对战
              </button>
              <button type="button" className="ds-ghost" onClick={() => onEditDeck(activeDeck.id)}>
                编辑卡组
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-y"
                data-testid="home-continue-builder-btn"
                onClick={() => onEditDeck(activeDeck.id)}
              >
                继续构筑
              </button>
              <button
                type="button"
                className="ds-ghost"
                data-testid="home-import-deck-btn"
                onClick={onOpenImport}
              >
                导入代码
              </button>
            </>
          )}
          {deckCount > 1 && (
            <button
              type="button"
              className="ds-ghost"
              data-testid="home-switch-deck-btn"
              onClick={onOpenSwitchDeck}
            >
              切换
            </button>
          )}
        </div>
      </div>

      {breakdown.coverCards.length > 0 ? (
        <ShowcaseFan variant="ds" cards={breakdown.coverCards} onZoom={onZoomCard} />
      ) : (
        <EmptyDeckFan cardBackId={cardBackId} />
      )}
    </section>
  );
}
