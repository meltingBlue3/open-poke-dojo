import { createHash } from "node:crypto";
import {
  defaultFormatInfo,
  freeze,
  readPackage,
  type PresetDeck,
  type CardCatalogEntry,
  type ResolvedProfile,
} from "@open-poke-dojo/cards";
import type { ImportFace } from "@open-poke-dojo/cards/client";
import { canonical, type MatchContentBundle, type MatchRuleset } from "@open-poke-dojo/engine";
import type { PublicCatalog } from "@open-poke-dojo/protocol";
import { standardRuleset } from "@open-poke-dojo/rules";
import { fail } from "./sessions/failure.js";

interface ProviderInfo {
  readonly digest: string;
  readonly catalog: PublicCatalog;
  readonly presets: PresetDeck[];
}
export type DiscoveryFace = Pick<
  CardCatalogEntry,
  | "printId"
  | "name"
  | "category"
  | "setCode"
  | "collectorNumber"
  | "attribute"
  | "artPrintId"
  | "accentHex"
  | "showcaseOrder"
> & { printed?: { setCode: string | null; collectorNumber: string | null } };
export interface ProfileAccess {
  readonly rules: MatchRuleset;
  hasPrint(id: number): boolean;
  /** Bulk, metadata-only membership for catalog paging. */
  membership(): (id: number) => boolean;
  face(id: number): CardCatalogEntry | undefined;
  /** A trusted, bounded selection for deck validation and admission, before freezing. */
  contentFor(ids: Iterable<number>): MatchContentBundle;
  summaries(): Iterable<ImportFace>;
  named?(name: string): readonly ImportFace[];
}
export interface InMemoryProvider extends ProviderInfo {
  readonly profiles: Record<string, ResolvedProfile>;
}
export interface IndexedProvider extends ProviderInfo {
  readonly indexed: {
    profile(format: string): ProfileAccess | undefined;
    discovery(): Iterable<DiscoveryFace>;
    known(id: number): boolean;
  };
  close(): void;
}
export type ContentProvider = InMemoryProvider | IndexedProvider;

export function* discovery(provider: ContentProvider): Iterable<DiscoveryFace> {
  if ("indexed" in provider) return yield* provider.indexed.discovery();
  const seen = new Set<number>();
  for (const p of Object.values(provider.profiles))
    for (const key of Object.keys(p.content.prints)) {
      const id = Number(key);
      if (seen.has(id)) continue;
      seen.add(id);
      const face = p.summary ? p.summary(id) : p.catalog[id];
      if (!face) throw Error("MISSING_CATALOG_SUMMARY");
      yield face;
    }
}
export function knownPrint(provider: ContentProvider, id: number): boolean {
  return "indexed" in provider
    ? provider.indexed.known(id)
    : Object.values(provider.profiles).some((p) => Object.hasOwn(p.content.prints, id));
}
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const digest = (value: unknown) =>
  createHash("sha256").update(canonical(value)).digest("hex");

export function requireProfile(provider: ContentProvider, format: string): ProfileAccess {
  if ("indexed" in provider) return provider.indexed.profile(format) ?? fail(404);
  if (!Object.hasOwn(provider.profiles, format)) fail(404);
  const p = provider.profiles[format]!;
  const hasPrint = (id: number) => Object.hasOwn(p.content.prints, id);
  return {
    rules: p.rules,
    hasPrint,
    membership: () => hasPrint,
    face: (id) => (p.face ? p.face(id) : p.catalog[id]),
    contentFor: () => p.content,
    *summaries() {
      for (const key of Object.keys(p.content.prints)) {
        const id = Number(key);
        yield (p.summary ? p.summary(id) : p.catalog[id])!;
      }
    },
  };
}
export function packageProvider(bytes: Uint8Array): InMemoryProvider {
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
export async function verificationProvider(): Promise<InMemoryProvider> {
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
