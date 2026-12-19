import { expect, test } from "vitest";
import { build } from "vite";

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
