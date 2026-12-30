import { manifest, formatFixtures } from "./catalog-fixture";
import { expect, test, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EffectiveCardRules } from "../src/components/EffectiveCardRules";
import { buildHudFromProjectedEntity } from "../src/utils/battleHud";
import { cardsForFormat, catalog, installCatalog, sampleHand } from "../src/services/catalog";
import {
  checkDeckLegality,
  checkDeckForPlay,
  formatLabel,
  formatShortLabel,
  getDeckBreakdown,
} from "../src/utils/deckHelpers";
import { catalogImage } from "../src/cardImages";
import { formatProjectedEvent } from "../src/services/matchView";

test("same print in different formats has independent effective facts, HUD and test hand eligibility", () => {
  const scoped = structuredClone(formatFixtures);
  const standard = scoped.find((item) => item.format === "standard")!;
  const expanded = scoped.find((item) => item.format === "expanded")!;
  expanded.cards["cn:209"]!.hp = 80;
  expanded.cards["cn:209"]!.setup = "ban";
  expanded.cards["cn:209"]!.name = "伊布（历史）";
  delete standard.cards["cn:9001"]!.artPrintId;
  const entity = {
    print: "cn:209",
    hp: 50,
    energyUnits: [[1]],
    statuses: [],
    roles: ["basic_energy"],
    forms: [["cn:209"]],
    attachments: ["cn:1"],
  };
  const deck = Array<string>(60).fill("cn:209");
  vi.stubEnv("VITE_CARD_ART_ROOT", "/test");
  try {
    installCatalog(manifest, scoped);
    expect(cardsForFormat("standard")["cn:209"]?.hp).toBe(60);
    expect(cardsForFormat("expanded")["cn:209"]?.hp).toBe(80);
    expect(buildHudFromProjectedEntity(cardsForFormat("standard"), entity)).toMatchObject({
      maxHp: 60,
    });
    expect(buildHudFromProjectedEntity(cardsForFormat("expanded"), entity)).toMatchObject({
      maxHp: 80,
    });
    expect(catalogImage("cn:9001")).toBe("/test/webp/cn/9001.webp");
    expect(sampleHand(deck, 2, "standard").hasOrdinaryBasic).toBe(true);
    expect(sampleHand(deck, 2, "expanded").hasOrdinaryBasic).toBe(false);
    expect(() => sampleHand(["cn:777777", ...deck.slice(1)], 2, "expanded")).toThrow();
    const entries = [
      { printId: "cn:209", count: 1 },
      { printId: "cn:1", count: 59 },
    ];
    expect(checkDeckLegality(entries, "standard").legal).toBe(true);
    expect(checkDeckLegality(entries, "expanded").legal).toBe(false);
    expect(getDeckBreakdown(entries, "expanded").pokemonEntries[0]?.card.name).toBe("伊布（历史）");
    expect(getDeckBreakdown(entries, "standard").pokemonEntries[0]?.card.name).toBe(
      standard.cards["cn:209"]!.name,
    );
    const historical = structuredClone(expanded.cards);
    const latest = structuredClone(scoped);
    latest[1]!.cards["cn:209"]!.name = "当前伊布";
    installCatalog(manifest, latest);
    // A detached historical match keeps its exact face even if no catalog profile is loaded.
    installCatalog(manifest);
    expect(cardsForFormat("standard")["cn:209"]).toBeUndefined();
    expect(
      formatProjectedEvent(
        { type: "cardsRevealed", seat: "A", prints: ["cn:209"] },
        (s) => s,
        historical,
      ),
    ).toContain("伊布（历史）");
  } finally {
    installCatalog(manifest, formatFixtures);
    vi.unstubAllEnvs();
  }
});

test("format labels and legality read formatMeta, and unavailable print facts are never borrowed", () => {
  const next = structuredClone(manifest);
  next.formats = ["standard", "era-csv3c"];
  next.formatMeta = {
    standard: { id: "standard", name: "当前标准", shortName: "标准" },
    "era-csv3c": {
      id: "era-csv3c",
      name: "无畏太晶 (CSV3C)",
      shortName: "CSV3C 无畏太晶",
      eraId: "CSV3C",
      startsOn: "2025-05-16",
    },
  };
  const standard = structuredClone(formatFixtures[0]!);
  const era = structuredClone(formatFixtures[1]!);
  era.format = "era-csv3c";
  delete era.cards["cn:209"];
  Object.values(era.cards).forEach((face) => (face.formats = ["era-csv3c"]));
  installCatalog(next, [standard, era]);
  try {
    expect(formatLabel("standard")).toBe("当前标准");
    expect(formatShortLabel("standard")).toBe("标准");
    expect(formatLabel("era-csv3c")).toBe("无畏太晶 (CSV3C)");
    expect(formatShortLabel("era-csv3c")).toBe("CSV3C 无畏太晶");
    const leg = checkDeckLegality([{ printId: "cn:209", count: 1 }], "era-csv3c");
    expect(leg.legal).toBe(false);
    expect(leg.formatViolations).toContain("cn:209");
    expect(leg.reasons.some((r) => r.includes("无畏太晶 (CSV3C)"))).toBe(true);
    // Loading a face for another practice format never changes the human-facing verdict.
    installCatalog(next, [era]);
    const cold = checkDeckLegality([{ printId: "cn:209", count: 1 }], "era-csv3c");
    expect(cold.reasons).toEqual(leg.reasons);
    expect(cold.legal).toBe(false);
    expect(getDeckBreakdown([{ printId: "cn:209", count: 1 }], "era-csv3c")).toMatchObject({
      total: 1,
      pokemonEntries: [],
      coverCards: [],
    });
  } finally {
    installCatalog(manifest, formatFixtures);
  }
});

test("refuses mixing profiles from different versions or swapping response formats", () => {
  const scoped = structuredClone(formatFixtures);
  scoped[1]!.contentVersion = "stale";
  expect(() => installCatalog(manifest, scoped)).toThrow("Mismatched format catalog");
  expect(catalog.contentVersion).toBe(manifest.contentVersion);
  scoped[1]!.contentVersion = manifest.contentVersion;
  scoped[1]!.format = scoped[0]!.format;
  expect(() => installCatalog(manifest, scoped)).toThrow("Mismatched format catalog");
});

test("inspection renders every effective supplied rule rather than using current catalog text or artwork", () => {
  const live = cardsForFormat("standard")["cn:209"]!;
  const pinned = {
    ...live,
    hp: 80,
    attacksSummary: [
      { id: "historical-attack", cost: [2, 5], name: "历史攻击", damage: 30, text: "历史效果文本" },
    ],
    abilitiesSummary: [{ id: "historical-ability", name: "旧特性", text: "旧特性文本" }],
  };
  vi.stubEnv("VITE_CARD_ART_ROOT", "https://art.example.test");
  try {
    const html = renderToStaticMarkup(createElement(EffectiveCardRules, { cards: [pinned] }));
    expect(html).toContain("生效规则");
    expect(html).toContain("HP 80");
    expect(html).toContain("历史效果文本");
    expect(html).toContain("旧特性文本");
    expect(html).not.toContain("HP 60");
    expect(html).not.toContain("art.example.test");
  } finally {
    vi.unstubAllEnvs();
  }
});

test("shared legal prints do not imply a deck saved in another format can join a match", () => {
  const deck = {
    format: "standard",
    cards: [
      { printId: "cn:209", count: 1 },
      { printId: "cn:1", count: 59 },
    ],
  };
  expect(checkDeckLegality(deck.cards, "expanded").legal).toBe(true);
  expect(checkDeckForPlay(deck, "standard").legal).toBe(true);
  expect(checkDeckForPlay(deck, "expanded")).toMatchObject({
    legal: false,
    reasons: [expect.stringContaining("卡组赛制")],
  });
});
