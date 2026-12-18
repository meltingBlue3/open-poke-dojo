import type { CardCatalogEntry } from "@open-poke-dojo/cards";
import { getAttributeMeta, resolveCardArtUrl } from "@open-poke-dojo/ui";
import { DeckFanCover } from "./DeckFanCover";
import { useState } from "react";
export function deckTheme(cards: CardCatalogEntry[]) {
  const key = getAttributeMeta(cards[0]?.attribute).key;
  return ["fire", "lightning", "psychic", "darkness", "dragon"].includes(key) ? key : "water";
}
const slots = { ds: ["c1", "c2", "c3"], st: ["sub1", "main", "sub2"], dk: ["p1", "p2", "p3"] };
export function ShowcaseFan({
  cards,
  variant,
  onZoom,
}: {
  cards: CardCatalogEntry[];
  variant: keyof typeof slots;
  onZoom?: (card: CardCatalogEntry) => void;
}) {
  const [failed, setFailed] = useState("");
  const ordered = [cards[1]!, cards[0]!, cards[2]!];
  const urls = ordered.map((c) => resolveCardArtUrl(c.printId, undefined, variant !== "ds"));
  if (urls.some((url) => !url || url === failed))
    return <DeckFanCover cards={cards} {...(onZoom ? { onCardClick: onZoom } : {})} />;
  return (
    <div className={variant === "dk" ? `dk-top ${deckTheme(cards)}` : variant + "-fan"}>
      {ordered.map((c, i) => (
        <img
          key={i}
          alt={c.name}
          src={urls[i]!}
          className={slots[variant][i]}
          onError={() => setFailed(urls[i]!)}
          role={onZoom ? "button" : undefined}
          tabIndex={onZoom ? 0 : undefined}
          onKeyDown={(e) => {
            if (e.key === "Enter") onZoom?.(c);
          }}
          onClick={() => onZoom?.(c)}
        />
      ))}
    </div>
  );
}
