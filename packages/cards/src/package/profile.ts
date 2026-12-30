import { z } from "zod";
import type { CardCatalogEntry, FormatInfo } from "../catalog-types.js";
import type { MatchContentBundle, MatchRuleset } from "@open-poke-dojo/engine";
import { definition, identifier } from "./definition.js";
import { formatInfo, print, printId, preset } from "./fields.js";

export const source = z.strictObject({
  version: identifier.refine((v) => v !== "verification"),
  prints: print.extend({ gameplayId: identifier }).array().min(1),
  revisions: z
    .strictObject({
      definition,
      // When present the ENTIRE effective text replaces the original printed text.
      face: print.pick({ text: true, slotText: true }).optional(),
    })
    .array()
    .min(1),
  formats: formatInfo
    .extend({
      firstTurn: z.strictObject({ attack: z.boolean(), supporter: z.boolean() }).optional(),
      playablePrintIds: printId.array().min(1),
      effectiveDefinitions: z
        .strictObject({ gameplayId: identifier, definitionId: identifier })
        .array()
        .min(1),
      unresolvedCombinations: identifier.array().min(1).array(),
    })
    .array()
    .min(1),
  presets: preset.array(),
});
export type PackageBody = z.infer<typeof source>;
export interface ResolvedProfile {
  content: MatchContentBundle;
  catalog: Record<string, CardCatalogEntry>;
  /** A single immutable effective face, without projecting the rest of the format. */
  face?(printId: string): CardCatalogEntry | undefined;
  /** Lightweight public fields, without attack, ability or trainer text projection. */
  summary?(
    printId: string,
  ):
    | (Pick<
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
        | "gameplayId"
        | "formats"
        | "basic"
        | "productAliases"
      > & { printed: { setCode: string | null; collectorNumber: string | null } })
    | undefined;
  rules: MatchRuleset;
}
export function publicFormat(f: PackageBody["formats"][number]): FormatInfo {
  return {
    id: f.id,
    name: f.name,
    ...(f.shortName !== undefined ? { shortName: f.shortName } : {}),
    ...(f.eraId !== undefined ? { eraId: f.eraId } : {}),
    ...(f.startsOn !== undefined ? { startsOn: f.startsOn } : {}),
    ...(f.legalMarks !== undefined ? { legalMarks: f.legalMarks } : {}),
    ...(f.toolsAreItems ? { toolsAreItems: true } : {}),
    ...(f.audience !== undefined ? { audience: f.audience } : {}),
  };
}

export function indexBy<T, K extends string | number>(rows: T[], key: (row: T) => K, kind: string) {
  const index = new Map<K, T>();
  for (const row of rows) {
    const id = key(row);
    if (index.has(id)) throw Error(`DUPLICATE_${kind}: ${id}`);
    index.set(id, row);
  }
  return index;
}
