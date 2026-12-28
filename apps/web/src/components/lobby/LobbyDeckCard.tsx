import { useMemo } from "react";
import { EnergyIcon, UiIcon } from "@open-poke-dojo/ui";
import type { UserDeck } from "../../services/dojoStore";
import { catalog } from "../../services/catalog";
import { usePrintFaces } from "../../services/queries";
import {
  checkDeckForPlay,
  deckPrintIds,
  formatShortLabel,
  getDeckBreakdown,
  type DeckBreakdown,
} from "../../utils/deckHelpers";
import { DeckCompositionBar } from "../DeckCompositionBar";
import { LobbyDeckArtwork } from "./LobbyDeckArtwork";
import type { LobbyModel } from "./useLobbyState";

function legalityLabel(
  deck: UserDeck,
  format: UserDeck["format"],
  loading: boolean,
  legal: boolean,
  total: number,
) {
  if (loading) return "加载中";
  if (deck.format !== format) return formatShortLabel(deck.format);
  if (legal) return `${total}/60`;
  return total < 60 ? `草稿 ${total}/60` : "需调整";
}

function LobbyDeckSelectionBadge({
  soloMirror,
  selectedA,
  selectedB,
}: {
  soloMirror: boolean;
  selectedA: boolean;
  selectedB: boolean;
}) {
  if (soloMirror) {
    if (!selectedA && !selectedB) return null;
    const seatClass = selectedA && selectedB ? "is-ab" : selectedB ? "is-b" : "is-a";
    const seatLabel = selectedA && selectedB ? "A/B" : selectedA ? "A" : "B";
    return <span className={`lobby-seat-badge ${seatClass}`}>{seatLabel}</span>;
  }
  if (!selectedA) return null;
  return (
    <span className="lobby-selected-pill">
      <UiIcon name="check" size={11} />
      已选
    </span>
  );
}

function LobbyDeckCompFooter({
  ready,
  isError,
  info,
}: {
  ready: boolean;
  isError: boolean;
  info: DeckBreakdown | null;
}) {
  if (ready && info) {
    return (
      <DeckCompositionBar
        compact
        pokemon={info.pokemon}
        trainer={info.trainer}
        energy={info.energy}
        total={info.total}
      />
    );
  }
  return (
    <div className="lobby-dcard-comp-skeleton">
      <div className="dk-ratio" />
      <div className="dk-nums">
        <span>{isError ? "构筑数据暂不可用" : "核对构成…"}</span>
      </div>
    </div>
  );
}

export function LobbyDeckCard({ model, deck }: { model: LobbyModel; deck: UserDeck }) {
  const { mode, format, profileReady, deckA, deckB, account, handleSelectDeckCard } = model;
  const ids = useMemo(() => deckPrintIds(deck.cards), [deck.cards]);
  const faces = usePrintFaces(
    deck.format,
    ids,
    ids.length > 0 && catalog.formats.includes(deck.format),
  );

  const leg = checkDeckForPlay(deck, format);
  const facesReady = ids.length === 0 || (Boolean(faces.data) && !faces.isError);
  const info = useMemo(
    () => (facesReady ? getDeckBreakdown(deck.cards, deck.format) : null),
    [facesReady, deck.cards, deck.format],
  );
  const totalCount = useMemo(
    () => deck.cards.reduce((sum, item) => sum + item.count, 0),
    [deck.cards],
  );
  const loading = deck.format === format && !profileReady;
  const selectedA = deck.id === deckA?.id;
  const selectedB = mode === "solo_mirror" && deck.id === deckB?.id;
  const selectedClass = selectedA ? "on" : selectedB ? "on-b" : "";
  const attrCode = info && info.total > 0 ? (info.coverCards[0]?.attribute ?? 11) : 11;

  return (
    <button
      type="button"
      data-testid={`lobby-deck-${deck.id}`}
      data-deck-legal={loading ? "loading" : leg.legal ? "true" : "false"}
      onClick={() => handleSelectDeckCard(deck)}
      className={`lobby-dcard ${selectedClass} ${leg.legal ? "" : "bad"}`}
    >
      <div className="lobby-dcard-cover">
        <LobbyDeckArtwork
          ready={facesReady}
          pending={faces.isPending}
          isError={faces.isError}
          coverCards={info?.coverCards ?? []}
          backId={account.cosmetics.cardBackId}
        />
        <span
          className={leg.legal ? "pill pill-dark lobby-badge-tr" : "pill pill-err lobby-badge-tr"}
        >
          {legalityLabel(deck, format, loading, leg.legal, totalCount)}
        </span>
        <LobbyDeckSelectionBadge
          soloMirror={mode === "solo_mirror"}
          selectedA={selectedA}
          selectedB={selectedB}
        />
      </div>

      <div className="lobby-dcard-head">
        <span className="lobby-dcard-title">
          <b title={deck.name}>{deck.name}</b>
        </span>
        <EnergyIcon code={attrCode} size={18} />
      </div>

      <div className="lobby-dcard-comp">
        <LobbyDeckCompFooter ready={facesReady} isError={faces.isError} info={info} />
      </div>
    </button>
  );
}
