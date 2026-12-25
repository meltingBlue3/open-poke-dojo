import { CardBackSvg, CardFace, resolveCardArtUrl } from "@open-poke-dojo/ui";
import { DeckFanCover } from "../DeckFanCover";
import type { getDeckBreakdown } from "../../utils/deckHelpers";

export function LobbyDeckArtwork({
  showFaces,
  info,
  backId,
}: {
  showFaces: boolean;
  info: ReturnType<typeof getDeckBreakdown>;
  backId: string;
}) {
  return (
    <>
      {" "}
      {!showFaces || info.coverCards.length === 0 ? (
        <div
          style={{
            height: "100%",
            display: "grid",
            placeItems: "center",
            opacity: 0.72,
          }}
        >
          <CardBackSvg backId={backId} width={60} />
        </div>
      ) : resolveCardArtUrl(info.coverCards[0]!.printId) ? (
        <CardFace
          card={info.coverCards[0]!}
          width="100%"
          density="medium"
          style={{ height: "100%", aspectRatio: "auto" }}
        />
      ) : (
        <DeckFanCover cards={info.coverCards} cardWidth={62} height={102} />
      )}
    </>
  );
}
