import { createHash } from "node:crypto";
import {
  defaultFormatInfo,
  freeze,
  readPackage,
  type PresetDeck,
  type ResolvedProfile,
} from "@open-poke-dojo/cards";
import { canonical } from "@open-poke-dojo/engine";
import type { PublicCatalog, PublicFormatCatalog } from "@open-poke-dojo/protocol";
import { standardRuleset } from "@open-poke-dojo/rules";
import { fail } from "./sessions/failure.js";

export interface ContentProvider {
  readonly digest: string;
  readonly catalog: PublicCatalog;
  readonly presets: PresetDeck[];
  readonly profiles: Record<string, ResolvedProfile>;
}
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const digest = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");

export function requireProfile(provider: ContentProvider, format: string): ResolvedProfile {
  if (!Object.hasOwn(provider.profiles, format)) fail(404);
  return provider.profiles[format]!;
}
export function publicFormat(provider: ContentProvider, format: string): PublicFormatCatalog {
  const { catalogNamespace, contentVersion } = provider.catalog;
  return {
    catalogNamespace,
    contentVersion,
    format,
    cards: requireProfile(provider, format).catalog,
  };
}
export function packageProvider(bytes: Uint8Array): ContentProvider {
  const pkg = readPackage(bytes, sha256);
  return freeze({
    catalog: {
      catalogNamespace: "package",
      contentVersion: pkg.version,
      formats: pkg.formats,
      formatMeta: pkg.formatMeta,
    },
    profiles: pkg.profiles,
    presets: pkg.presets,
    digest: pkg.sha256,
  });
}
export async function verificationProvider(): Promise<ContentProvider> {
  const { standardPlayableContent, verificationFaces, PRESET_DECKS } =
    await import("@open-poke-dojo/cards/verification");
  const formats = ["standard", "expanded"];
  const catalog: PublicCatalog = {
    catalogNamespace: "verification",
    contentVersion: "verification",
    formats,
    formatMeta: Object.fromEntries(formats.map((f) => [f, defaultFormatInfo(f)])),
  };
  const faces = verificationFaces();
  const profiles = Object.fromEntries(
    formats.map((format) => {
      const selected = Object.values(faces).filter((f) => f.formats.includes(format));
      const prints = Object.fromEntries(
        selected.map((f) => [
          f.printId,
          {
            ...standardPlayableContent.prints[f.printId]!,
            formats: [format],
          },
        ]),
      );
      const definitions = Object.fromEntries(
        selected.map((f) => [f.gameplayId, standardPlayableContent.definitions[f.gameplayId]!]),
      );
      return [
        format,
        {
          content: { version: catalog.contentVersion, prints, definitions },
          rules: { ...standardRuleset, format, granular: true },
          catalog: Object.fromEntries(
            selected.map((f) => [f.printId, { ...f, formats: [format] }]),
          ),
        },
      ];
    }),
  );
  return freeze({
    catalog,
    profiles,
    presets: PRESET_DECKS,
    digest: digest({ catalog, profiles }),
  });
}
