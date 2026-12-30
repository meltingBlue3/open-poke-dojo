import { formatPrintArtUrl, isCardPrintId } from "@open-poke-dojo/cards/print-id";
declare global {
  var __OPD_CARD_ART_BASE_URL__: string | undefined;
}

type ArtResolver = (printId: string, thumbnail: boolean) => string | null;
let resolveAsset: ArtResolver | undefined;

export function setCardArtResolver(resolver: ArtResolver): void {
  resolveAsset = resolver;
}

let configuredBaseUrl: string | undefined;

/**
 * Configure an optional real Chinese PTCG card-art CDN / local asset base URL.
 * When unset or when an image fails to load offline, CardFace falls back seamlessly to layered SVG artwork.
 */
export function setCardArtBaseUrl(baseUrl: string | undefined): void {
  const trimmed = baseUrl?.trim();
  configuredBaseUrl = trimmed ? trimmed.replace(/\/+$/, "") : undefined;
}

export function resolveCardArtUrl(
  printId: string,
  explicitBaseUrl?: string,
  thumbnail = false,
): string | null {
  if (!isCardPrintId(printId)) return null;
  if (explicitBaseUrl === undefined && resolveAsset) return resolveAsset(printId, thumbnail);
  const raw = explicitBaseUrl ?? configuredBaseUrl ?? globalThis.__OPD_CARD_ART_BASE_URL__;
  const base = raw?.trim().replace(/\/+$/, "");
  if (!base) return null;
  return formatPrintArtUrl(base, printId);
}
