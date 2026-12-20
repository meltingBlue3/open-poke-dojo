import { expect, test, vi } from "vitest";
import { build, resolveConfig } from "vite";

test("CP49 only a verification server can mount the legacy card art directory", async () => {
  vi.stubEnv("OPD_CARD_ART_DIR", "legacy-art");
  vi.stubEnv("VITE_CARD_ART_ROOT", "");
  vi.stubEnv("VITE_CARD_ART_BASE_URL", "");
  try {
    for (const mode of ["verification", "development", "rehearsal", "production"]) {
      const config = await resolveConfig({ mode, logLevel: "silent" }, "serve");
      expect(
        config.plugins.some((plugin) => plugin.name === "dojo-local-card-art"),
        mode,
      ).toBe(mode === "verification" || mode === "development");
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

test("CP50 formal Web cannot start a verification session, even from an old browser profile", async () => {
  const result = await build({ mode: "production", logLevel: "silent", build: { write: false } });
  if (!("output" in result)) throw Error("one production build expected");
  const chunks = result.output.filter((asset) => asset.type === "chunk");
  const modules = chunks
    .flatMap((c) => Object.keys(c.modules))
    .join("\n")
    .replaceAll("\\", "/");
  expect(modules).not.toMatch(
    /cards\/dist\/(?:stage3|verification|catalog)\b|dojoStore|cardImages|localMatch/,
  );
  const code = chunks.map((c) => c.code).join("\n");
  expect(code).toContain("暂无已批准的卡牌内容包");
  expect(code).not.toMatch(/local-stage4-v1|deck-charizard-ex|OPD1-/);
}, 30000);

test("CP49/50 rehearsal client loads the shared board without fixture decks, legacy local storage, aliases or offline authority", async () => {
  const result = await build({ mode: "rehearsal", logLevel: "silent", build: { write: false } });
  if (!("output" in result)) throw Error("one rehearsal build expected");
  const chunks = result.output.filter((asset) => asset.type === "chunk");
  const modules = chunks
    .flatMap((c) => Object.keys(c.modules))
    .join("\n")
    .replaceAll("\\", "/");
  expect(modules).toMatch(/screens\/BattleScreen/);
  expect(modules).not.toMatch(
    /cards\/dist\/(?:stage3|verification|catalog)\b|dojoStore|cardImages|localMatch|tools\/card-|database\/dist/,
  );
  const code = chunks.map((c) => c.code).join("\n");
  expect(code).toContain("OPD2-");
  expect(code).not.toMatch(
    /local-stage4-v1|deck-charizard-ex|OPD1-|cards\.sqlite3|candidateDigest|BEGIN PRIVATE KEY/,
  );
}, 30000);
