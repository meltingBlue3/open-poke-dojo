import opening from "./opening.module.css";
import { useState, type CSSProperties } from "react";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

function MulliganHands({ model }: { model: PreMatchModel }) {
  const { catalog, view, seat, isSpectator, setZoomCard } = model;
  const [index, setIndex] = useState(view.mulligans.length - 1);
  const hand = view.mulligans[index];
  if (!hand) return null;
  const owner = isSpectator ? hand.seat : hand.seat === seat ? "你" : "对手";
  return (
    <div className="pm-notice-banner mulligan">
      <div className={opening.summary}>
        <span>{owner}没有抽到基础宝可梦，已重洗重抽</span>
        {view.mulligans.length > 1 && (
          <div className={opening.page}>
            <button
              type="button"
              aria-label="上一次重抽"
              disabled={!index}
              onClick={() => setIndex(index - 1)}
            >
              <UiIcon name="chevron-left" size={15} />
            </button>
            {index + 1} / {view.mulligans.length}
            <button
              type="button"
              aria-label="下一次重抽"
              disabled={index + 1 === view.mulligans.length}
              onClick={() => setIndex(index + 1)}
            >
              <UiIcon name="chevron-right" size={15} />
            </button>
          </div>
        )}
      </div>
      <div key={index} className={opening.cards} role="group" aria-label="重抽前已公开的手牌">
        {hand.prints.map((print, i) => {
          const card = catalog[print];
          return (
            card && (
              <div
                key={i}
                data-fx="mulligan"
                style={{ "--cut-index": (hand.prints.length - 1) / 2 - i } as CSSProperties}
              >
                <CardFace
                  card={card}
                  density="micro"
                  width="100%"
                  onClick={() => setZoomCard(card)}
                />
              </div>
            )
          );
        })}
      </div>
    </div>
  );
}

export function PreMatchNotices({ model }: { model: PreMatchModel }) {
  const { activeMatch, matchError, pausedReason, concedeMatch, isSpectator, view } = model;
  return (
    <>
      {isSpectator && (
        <div data-testid="spectator-banner" className="pm-notice-banner spectator">
          <span>观战模式 · 公开视角（仅展示双方公开场上状态）</span>
          {activeMatch.roomCode && (
            <span className="pm-notice-room">房号 {activeMatch.roomCode}</span>
          )}
        </div>
      )}

      {pausedReason && (
        <div role="status" data-testid="battle-paused-banner" className="pm-notice-banner paused">
          {pausedReason}
        </div>
      )}

      {matchError && (
        <div role="alert" data-testid="prematch-error-banner" className="pm-notice-banner error">
          <span className="pm-notice-error-text">{matchError}</span>
          <div className="pm-notice-actions">
            {!isSpectator && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm(`确认让席位 ${model.seat} 投降并退出对局？此操作不可撤销。`))
                    concedeMatch();
                }}
                className="pm-notice-concede-btn"
              >
                投降并退出
              </button>
            )}
          </div>
        </div>
      )}

      {view.mulligans.length > 0 && <MulliganHands key={view.mulligans.length} model={model} />}
    </>
  );
}
