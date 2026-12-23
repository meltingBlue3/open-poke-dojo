import { createHash } from "node:crypto";
import { defaultFormatInfo, freeze, readPackage, type DeckCardEntry } from "@open-poke-dojo/cards";
import { canonical, type MatchContentBundle } from "@open-poke-dojo/engine";
import type { PublicCatalog } from "@open-poke-dojo/protocol";

export interface ContentProvider {
  readonly content: MatchContentBundle;
  readonly digest: string;
  readonly catalog: PublicCatalog;
  readonly legacyImport?: (code: string) => DeckCardEntry[];
}
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const digest = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");

export function packageProvider(bytes: Uint8Array): ContentProvider {
  const {
    content,
    catalog: cards,
    presets,
    formats,
    formatMeta,
    sha256: hash,
  } = readPackage(bytes, sha256);
  return freeze({
    content,
    digest: hash,
    catalog: {
      catalogNamespace: "package",
      contentVersion: content.version,
      formats: [...formats],
      formatMeta: { ...formatMeta },
      cards,
      presets,
    },
  });
}
export async function verificationProvider(): Promise<ContentProvider> {
  const { standardPlayableContent, verificationFaces, PRESET_DECKS, parseDeckCode } =
    await import("@open-poke-dojo/cards/verification");
  const content = { ...standardPlayableContent, version: "verification" };
  const cards = verificationFaces();
  const catalog: PublicCatalog = {
    catalogNamespace: "verification",
    contentVersion: content.version,
    cards,
    presets: PRESET_DECKS,
    formats: ["standard", "expanded"],
    formatMeta: {
      standard: defaultFormatInfo("standard"),
      expanded: defaultFormatInfo("expanded"),
    },
  };
  return freeze({
    content,
    catalog,
    legacyImport: parseDeckCode,
    digest: digest({ content, catalog }),
  });
}
