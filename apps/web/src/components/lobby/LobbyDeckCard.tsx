import { EnergyIcon } from "@open-poke-dojo/ui";
import type { UserDeck } from "../../services/dojoStore";
import { checkDeckForPlay, getDeckBreakdown, formatLabel } from "../../utils/deckHelpers";
import { LobbyDeckArtwork } from "./LobbyDeckArtwork";
import type { LobbyModel } from "./useLobbyState";

type Info = ReturnType<typeof getDeckBreakdown>;

function legalityLabel(
  deck: UserDeck,
  format: UserDeck["format"],
  loading: boolean,
  legal: boolean,
  total: number,
) {
  if (loading) return "目录加载中";
  if (deck.format !== format) return formatLabel(deck.format);
  if (legal) return `${total}/60`;
  return total < 60 ? `草稿 ${total}/60` : "当前赛制锁定";
}

function energyAttribute(showFaces: boolean, info: Info) {
  return showFaces && info.total > 0 ? (info.coverCards[0]?.attribute ?? 11) : 11;
}

export function LobbyDeckCard({ model, deck }: { model: LobbyModel; deck: UserDeck }) {
  const { mode, format, profileReady, deckA, deckB, account, handleSelectDeckCard } = model;
  const leg = checkDeckForPlay(deck, format);
  const info = getDeckBreakdown(deck.cards, deck.format);
  const showFaces = deck.format === format && profileReady;
  const loading = deck.format === format && !profileReady;
  const selectedA = deck.id === deckA?.id;
  const selectedB = mode === "solo_mirror" && deck.id === deckB?.id;
  const highlighted = selectedA || selectedB;

  return (
    <button
      type="button"
      data-testid={`lobby-deck-${deck.id}`}
      data-deck-legal={loading ? "loading" : leg.legal ? "true" : "false"}
      onClick={() => handleSelectDeckCard(deck)}
      className={`dcard ${highlighted ? (selectedA ? "on" : "on-b") : ""} ${leg.legal ? "" : "bad"}`}
    >
      <div className="dc-art">
        <LobbyDeckArtwork showFaces={showFaces} info={info} backId={account.cosmetics.cardBackId} />
        <span className={leg.legal ? "pill pill-dark" : "pill pill-err"}>
          {legalityLabel(deck, format, loading, leg.legal, info.total)}
        </span>
        {mode === "solo_mirror" && highlighted && (
          <span className={`side-tag ${selectedB ? "b" : ""}`}>
            {selectedA && selectedB ? "A/B" : selectedA ? "A" : "B"}
          </span>
        )}
      </div>
      <div className="dc-row">
        <b>{deck.name}</b>
        <EnergyIcon code={energyAttribute(showFaces, info)} size={19} />
      </div>
    </button>
  );
}
