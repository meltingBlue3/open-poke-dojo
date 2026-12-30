import "./catalog-fixture";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogImage, imageUrl } from "../src/cardImages";
import { CARD_CATALOG } from "@open-poke-dojo/test-utils/verification";

afterEach(() => vi.unstubAllEnvs());
describe("Card Print illustrations", () => {
  it("uses distinct thumbnail and full paths and keeps match identity intact", () => {
    vi.stubEnv("VITE_CARD_ART_ROOT", "https://art.example.test/opd///");
    expect(catalogImage("cn:32003", true)).toBe(
      "https://art.example.test/opd/thumbs/cn/16936.webp",
    );
    expect(catalogImage("cn:32003")).toBe("https://art.example.test/opd/webp/cn/16936.webp");
    expect(CARD_CATALOG["cn:32003"]?.printId).toBe("cn:32003");
    expect(catalogImage("cn:12713")).toBe(imageUrl("cn:12713"));
    expect(catalogImage("cn:30021")).toBe(imageUrl("cn:4158"));
    expect(CARD_CATALOG["cn:30021"]?.trainerText).toBe("最大HP增加50。");
    expect(CARD_CATALOG["cn:4158"]).toBeUndefined();
  });
  it("avoids unrelated local files and unmapped synthetic samples", () => {
    vi.stubEnv("VITE_CARD_ART_ROOT", "/card-art");
    expect(["cn:9001", "cn:9002", "cn:9003"].map((id) => catalogImage(id))).toEqual([
      "/card-art/webp/cn/22787.webp",
      "/card-art/webp/cn/23324.webp",
      "/card-art/webp/cn/5970.webp",
    ]);
    expect(
      Object.values(CARD_CATALOG)
        .filter((card) => !catalogImage(card.printId))
        .map((c) => c.printId),
    ).toEqual(["cn:30003", "cn:30004", "cn:30016", "cn:30018"]);
  });
  it("supports a flat URL template and offline fallback", () => {
    vi.stubEnv("VITE_CARD_ART_ROOT", "");
    vi.stubEnv("VITE_CARD_ART_BASE_URL", "/old/{printId}.webp");
    expect(catalogImage("cn:9001")).toBe("/old/cn/22787.webp");
    vi.stubEnv("VITE_CARD_ART_BASE_URL", "");
    expect(catalogImage("cn:9001")).toBeNull();
  });
});
