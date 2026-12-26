import "./catalog-fixture";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogImage, imageUrl } from "../src/cardImages";
import { CARD_CATALOG } from "@open-poke-dojo/test-utils/verification";

afterEach(() => vi.unstubAllEnvs());
describe("Card Print illustrations", () => {
  it("uses distinct thumbnail and full paths and keeps match identity intact", () => {
    vi.stubEnv("VITE_CARD_ART_ROOT", "https://art.example.test/opd///");
    expect(catalogImage(32003, true)).toBe("https://art.example.test/opd/thumbs/16936.webp");
    expect(catalogImage(32003)).toBe("https://art.example.test/opd/webp/16936.webp");
    expect(CARD_CATALOG[32003]?.printId).toBe(32003);
    expect(catalogImage(12713)).toBe(imageUrl(12713));
    expect(catalogImage(30021)).toBe(imageUrl(4158));
    expect(CARD_CATALOG[30021]?.trainerText).toBe("最大HP增加50。");
    expect(CARD_CATALOG[4158]).toBeUndefined();
  });
  it("avoids unrelated local files and unmapped synthetic samples", () => {
    vi.stubEnv("VITE_CARD_ART_ROOT", "/card-art");
    expect([9001, 9002, 9003].map((id) => catalogImage(id))).toEqual([
      "/card-art/webp/22787.webp",
      "/card-art/webp/23324.webp",
      "/card-art/webp/5970.webp",
    ]);
    expect(
      Object.values(CARD_CATALOG)
        .filter((card) => !catalogImage(card.printId))
        .map((c) => c.printId),
    ).toEqual([30003, 30004, 30016, 30018]);
  });
  it("supports a flat URL template and offline fallback", () => {
    vi.stubEnv("VITE_CARD_ART_ROOT", "");
    vi.stubEnv("VITE_CARD_ART_BASE_URL", "/old/{printId}.webp");
    expect(catalogImage(9001)).toBe("/old/22787.webp");
    vi.stubEnv("VITE_CARD_ART_BASE_URL", "");
    expect(catalogImage(9001)).toBeNull();
  });
});
