import "./catalog-fixture";
import { expect, test } from "vitest";
import { buildHudFromProjectedEntity } from "../src/utils/battleHud";
import { catalog, installCatalog, sampleHand } from "../src/services/catalog";
import { checkDeckLegality, formatLabel, formatShortLabel } from "../src/utils/deckHelpers";
import { catalogImage } from "../src/cardImages";
import { vi } from "vitest";
test("same print numbers from a new catalog never pick up fixture images, HUD or test hand eligibility", () => {
  const first = catalog;
  const second = structuredClone(first);
  second.catalogNamespace = "package";
  second.contentVersion = "sample-2";
  const face = second.cards[209]!;
  face.hp = 80;
  face.setup = "ban";
  delete second.cards[9001]!.artPrintId;
  const entity = {
    print: 209,
    hp: 50,
    energyUnits: [[1]],
    statuses: [],
    roles: ["basic_energy"],
    forms: [[209]],
    attachments: [1],
  };
  expect(buildHudFromProjectedEntity(first.cards, entity)).toMatchObject({ maxHp: 60 });
  expect(buildHudFromProjectedEntity(second.cards, entity)).toMatchObject({ maxHp: 80 });
  const deck = Array<number>(60).fill(209);
  expect(sampleHand(deck, 2).hasOrdinaryBasic).toBe(true);
  vi.stubEnv("VITE_CARD_ART_ROOT", "/test");
  try {
    installCatalog(second);
    expect(catalogImage(9001)).toBe("/test/webp/9001.webp");
    expect(sampleHand(deck, 2).hasOrdinaryBasic).toBe(false);
    expect(() => sampleHand([777777, ...deck.slice(1)], 2)).toThrow();
  } finally {
    installCatalog(first);
    vi.unstubAllEnvs();
  }
});

test("format labels and legality messages read formatMeta for historical eras", () => {
  const first = catalog;
  const second = structuredClone(first);
  second.formats = ["standard", "era-csv3c"];
  second.formatMeta = {
    standard: { id: "standard", name: "当前标准", shortName: "标准" },
    "era-csv3c": {
      id: "era-csv3c",
      name: "无畏太晶 (CSV3C)",
      shortName: "CSV3C 无畏太晶",
      eraId: "CSV3C",
      startsOn: "2025-05-16",
    },
  };
  second.cards[209]!.formats = ["standard"];
  installCatalog(second);
  try {
    expect(formatLabel("standard")).toBe("当前标准");
    expect(formatShortLabel("standard")).toBe("标准");
    expect(formatLabel("era-csv3c")).toBe("无畏太晶 (CSV3C)");
    expect(formatShortLabel("era-csv3c")).toBe("CSV3C 无畏太晶");
    const leg = checkDeckLegality([{ printId: 209, count: 1 }], "era-csv3c");
    expect(leg.legal).toBe(false);
    expect(leg.reasons.some((r) => r.includes("无畏太晶 (CSV3C)"))).toBe(true);
  } finally {
    installCatalog(first);
  }
});
