import { CardBackSvg } from "@open-poke-dojo/ui";
import type { CardCatalogEntry } from "@open-poke-dojo/cards/client";
import { ShowcaseFan } from "../ShowcaseFan";

export interface LobbyDeckArtworkProps {
  ready: boolean;
  pending: boolean;
  isError: boolean;
  coverCards: CardCatalogEntry[];
  backId: string;
}

export function LobbyDeckArtwork({
  ready,
  pending,
  isError,
  coverCards,
  backId,
}: LobbyDeckArtworkProps) {
  if (!ready && pending) {
    return (
      <div className="dk-top dk-top-skeleton" aria-busy="true">
        <span className="dk-skeleton-copy">加载卡面…</span>
      </div>
    );
  }
  if (isError) {
    return (
      <div className="dk-top dk-top-error">
        <span>卡面暂不可用</span>
      </div>
    );
  }
  if (coverCards.length > 0) {
    return <ShowcaseFan cards={coverCards} variant="dk" />;
  }
  return (
    <div className="dk-top colorless dk-top-empty">
      <CardBackSvg backId={backId} width={58} />
    </div>
  );
}
