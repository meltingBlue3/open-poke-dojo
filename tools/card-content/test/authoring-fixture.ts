import { normalizeHistoricalPackage } from "@open-poke-dojo/cards";

// Append synthetic definitions to a single-profile package in a test. Do not add them
// to any shipping source file or infer membership in additional profiles.
export function withFixtureCards(
  bytes: Buffer,
  version: string,
  additions: {
    printId: string;
    definition: { gameplayId: string; definitionId: string; [field: string]: unknown };
  }[],
) {
  const raw = JSON.parse(bytes.toString("utf8"));
  const normalized = raw.schemaVersion !== 4 ? normalizeHistoricalPackage(raw) : raw;
  const { prints, revisions, formats } = normalized as {
    prints: Record<string, unknown>[];
    revisions: Record<string, unknown>[];
    formats: { playablePrintIds: string[]; effectiveDefinitions: Record<string, unknown>[] }[];
  };
  if (formats.length !== 1) throw Error("Expected a single test profile");
  for (const { printId, definition } of additions) {
    const { gameplayId, definitionId } = definition;
    prints.push({ printId, gameplayId });
    revisions.push({ definition });
    formats[0]!.playablePrintIds.push(printId);
    formats[0]!.effectiveDefinitions.push({ gameplayId, definitionId });
  }
  return { version, prints, revisions, formats, presets: [] };
}
