import { CardBackSvg, CardFace } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { BattlePlayerView, ZoneInspectorState } from "../logic/models";

export function TableBack({ backId, width }: { backId: string; width: number }) {
  if (backId !== "classic-blue" && backId !== "crimson-dojo")
    return <CardBackSvg backId={backId} width={width} />;
  return (
    <div
      role="img"
      aria-label="卡背"
      className={backId === "crimson-dojo" ? "table-back red" : "table-back"}
      style={{ width, fontSize: width / 10 }}
    />
  );
}

export function BattlePiles({
  opponent,
  player,
  name,
  pileW,
  backId,
  catalog,
  onOpenZoneModal,
}: {
  opponent: boolean;
  player: BattlePlayerView;
  name: string;
  pileW: number;
  backId: string;
  catalog: BattleCatalog;
  onOpenZoneModal: (zone: ZoneInspectorState) => void;
}) {
  const top = player.discard.at(-1);
  const lastCard = top === undefined ? undefined : catalog[top];
  return (
    <>
      <div className="table-piles" data-count={player.deck}>
        <div className="pile-stack" data-fx-anchor="deck">
          <TableBack backId={backId} width={pileW} />
          <span>牌库 {player.deck}</span>
        </div>
        <button
          type="button"
          className="pile-stack discard-stack"
          data-fx-anchor="discard"
          data-count={player.discard.length}
          style={{ width: pileW }}
          aria-label={opponent ? "查看对手弃牌堆" : "查看我方弃牌堆"}
          data-testid={opponent ? "opp-discard-btn" : "self-discard-btn"}
          onClick={() =>
            onOpenZoneModal({
              title: name + " 弃牌堆",
              prints: player.discard,
              ...(opponent ? {} : { ownDiscard: true }),
            })
          }
        >
          {lastCard && <CardFace card={lastCard} width="100%" density="micro" />}
          <span>弃牌 {player.discard.length}</span>
        </button>
      </div>
      <button
        type="button"
        className="lost-zone"
        data-fx-anchor="lost"
        data-count={player.lostZone.length}
        data-empty={player.lostZone.length === 0 ? "true" : "false"}
        aria-label={name + " 放逐区"}
        onClick={() => onOpenZoneModal({ title: name + " 放逐区", prints: player.lostZone })}
      >
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor">
          <ellipse cx="8" cy="8" rx="5" ry="7" transform="rotate(35 8 8)" />
          <ellipse cx="8" cy="8" rx="5" ry="7" transform="rotate(-35 8 8)" />
        </svg>
        放逐 {player.lostZone.length}
      </button>
    </>
  );
}

export function BattlePrizeTrack({
  prizes,
  prizeW,
  faceUpPrizes,
  catalog,
  backId,
}: {
  prizes: readonly boolean[];
  faceUpPrizes?: readonly (string | null)[] | undefined;
  catalog: BattleCatalog;
  prizeW: number;
  backId: string;
}) {
  return (
    <div className="table-prizes" data-count={prizes.filter(Boolean).length}>
      {prizes.map((has, idx) => (
        <div
          className="prize-slot"
          data-fx-anchor={`prize${idx}`}
          key={idx}
          style={{ width: prizeW, aspectRatio: "1 / 1.3967" }}
        >
          {has &&
            (faceUpPrizes?.[idx] && catalog[faceUpPrizes[idx]!] ? (
              <CardFace card={catalog[faceUpPrizes[idx]!]!} width={prizeW} density="micro" />
            ) : (
              <TableBack backId={backId} width={prizeW} />
            ))}
        </div>
      ))}
    </div>
  );
}
