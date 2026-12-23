// Append synthetic definitions to a single-profile package in a test. Do not add them
// to any shipping source file or infer membership in additional profiles.
export function withFixtureCards(
  bytes: Buffer,
  version: string,
  additions: {
    printId: number;
    definition: { gameplayId: string; definitionId: string; [field: string]: unknown };
  }[],
) {
  const { prints, revisions, formats } = JSON.parse(bytes.toString("utf8"));
  if (formats.length !== 1) throw Error("Expected a single test profile");
  for (const { printId, definition } of additions) {
    const { gameplayId, definitionId } = definition;
    prints.push({ printId, gameplayId });
    revisions.push({ definition });
    formats[0].playablePrintIds.push(printId);
    formats[0].effectiveDefinitions.push({ gameplayId, definitionId });
  }
  return { version, prints, revisions, formats, presets: [] };
}
