import { expect, test } from "vitest";
import { build } from "vite";
test("one player build includes the common board and excludes fixture data, server and offline authority", async () => {
  const result = await build({ mode: "production", logLevel: "silent", build: { write: false } });
  if (!("output" in result)) throw Error("one client build expected");
  const chunks = result.output.filter((asset) => asset.type === "chunk");
  const modules = chunks
    .flatMap((c) => Object.keys(c.modules))
    .join("\n")
    .replaceAll("\\", "/");
  expect(modules).toMatch(/screens\/BattleScreen/);
  expect(modules).not.toMatch(
    /cards\/dist\/(?:stage3|verification|catalog|schemas|package\/definition)\b|localMatch|core\/engine|tools\/simulator|tools\/card-|database\/dist/,
  );
  const code = chunks.map((c) => c.code).join("\n");
  expect(code).toContain("OPD2-");
  expect(
    code.match(
      /local-stage4-v1|deck-charizard-ex|OPD1-|cards\.sqlite3|candidateDigest|\/api\/v2|BEGIN PRIVATE KEY/,
    ),
  ).toBeNull();
}, 30000);
