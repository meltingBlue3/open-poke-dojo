import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CardFace, type CardInPlayHud, type CardPresentation } from "../src/CardFace.js";
import { buildVisibleEnergySlots } from "../src/CardEnergyRow.js";

const EMOJI_RE =
  /(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]|\uFE0F)/gu;

function expectNoEmoji(markup: string): void {
  expect(markup.match(EMOJI_RE)).toBeNull();
}

const BASIC_POKEMON: CardPresentation = {
  printId: "cn:101",
  artPrintId: null,
  name: "小火龙",
  category: "pokemon",
  attribute: 2,
  stage: "basic",
  hp: 70,
  retreat: 1,
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "001/100",
  attacksSummary: [
    { id: "atk-ember", name: "火花", cost: [2, 11], damage: 30, text: "丢弃1个火能量。" },
  ],
  abilitiesSummary: [],
  accentHex: "#E04F33",
};

const RULE_BOX_POKEMON: CardPresentation = {
  printId: "cn:102",
  artPrintId: null,
  name: "喷火龙ex",
  category: "pokemon",
  attribute: 2,
  stage: "stage2",
  hp: 330,
  retreat: 2,
  formats: ["standard"],
  ruleTags: ["ex", "tera"],
  setCode: "TEST",
  collectorNumber: "002/100",
  abilitiesSummary: [
    { id: "ab-reign", name: "炼狱支配", text: "进化时可从牌库附着最多3张火能量。" },
  ],
  attacksSummary: [
    { id: "atk-burn", name: "燃烧黑暗", cost: [2, 2], damage: 180, text: "追加奖赏伤害。" },
    { id: "atk-flare", name: "炽焰强袭", cost: [2, 2, 11], damage: 240, text: "下回合无法使用。" },
  ],
  accentHex: "#E04F33",
};

const TRAINER_CARDS: readonly CardPresentation[] = [
  {
    printId: "cn:201",
    artPrintId: null,
    name: "高级球",
    category: "trainer",
    subtype: "item",
    formats: ["standard"],
    ruleTags: [],
    setCode: "TEST",
    collectorNumber: "010/100",
    attacksSummary: [],
    abilitiesSummary: [],
    trainerText: "丢弃2张手牌，从牌库检索1张宝可梦卡。",
    accentHex: "#2D8AD3",
  },
  {
    printId: "cn:202",
    artPrintId: null,
    name: "博士的研究",
    category: "trainer",
    subtype: "supporter",
    formats: ["standard"],
    ruleTags: [],
    setCode: "TEST",
    collectorNumber: "011/100",
    attacksSummary: [],
    abilitiesSummary: [],
    trainerText: "丢弃全部手牌并抽7张卡。",
    accentHex: "#E05A33",
  },
  {
    printId: "cn:203",
    artPrintId: null,
    name: "勇气的护符",
    category: "trainer",
    subtype: "pokemon_tool",
    formats: ["standard"],
    ruleTags: [],
    setCode: "TEST",
    collectorNumber: "012/100",
    attacksSummary: [],
    abilitiesSummary: [],
    trainerText: "附着的基础宝可梦最大HP+50。",
    accentHex: "#7C4DCA",
  },
  {
    printId: "cn:204",
    artPrintId: null,
    name: "深钵镇",
    category: "trainer",
    subtype: "stadium",
    formats: ["standard"],
    ruleTags: [],
    setCode: "TEST",
    collectorNumber: "013/100",
    attacksSummary: [],
    abilitiesSummary: [],
    trainerText: "每回合双方可各检索1张无规则框的基础宝可梦。",
    accentHex: "#259A6D",
  },
];

const BASIC_ENERGY: CardPresentation = {
  printId: "cn:301",
  artPrintId: null,
  name: "基本火能量",
  category: "energy",
  attribute: 2,
  basic: true,
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "020/100",
  attacksSummary: [],
  abilitiesSummary: [],
  accentHex: "#E04F33",
};

const SPECIAL_ENERGY: CardPresentation = {
  printId: "cn:302",
  artPrintId: null,
  name: "光辉能量",
  category: "energy",
  attribute: 11,
  basic: false,
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "021/100",
  attacksSummary: [],
  abilitiesSummary: [],
  energyText: "只要附着于宝可梦，提供1个任意属性能量。",
  accentHex: "#949BA4",
};

describe("buildVisibleEnergySlots", () => {
  it("caps flat energy codes and reports overflow accurately", () => {
    const result = buildVisibleEnergySlots([1, 2, 3, 4, 5, 6], undefined, 5);
    expect(result.slots).toHaveLength(5);
    expect(result.slots.every((slot) => !slot.grouped && slot.codes.length === 1)).toBe(true);
    expect(result.overflow).toBe(1);
  });

  it("preserves multi-unit energy groups and truncates an oversized first group cleanly", () => {
    const grouped = buildVisibleEnergySlots(
      [2, 2, 3, 4],
      [{ codes: [2, 2], label: "双火" }, { codes: [3] }, { codes: [4, 4], label: "超限双雷" }],
      3,
    );
    expect(grouped.slots).toEqual([
      { grouped: true, codes: [2, 2], label: "双火" },
      { grouped: false, codes: [3], label: undefined },
    ]);
    expect(grouped.overflow).toBe(1);

    const firstGroupClipped = buildVisibleEnergySlots(
      [11, 11, 11, 11],
      [{ codes: [11, 11, 11, 11], label: "四倍能量" }],
      2,
    );
    expect(firstGroupClipped.slots).toEqual([
      { grouped: true, codes: [11, 11], label: "四倍能量" },
    ]);
    expect(firstGroupClipped.overflow).toBe(2);
  });
});

describe("CardFace", () => {
  it("renders all card categories and densities without Emoji", () => {
    const densities = ["micro", "compact", "medium", "full"] as const;

    for (const density of densities) {
      const pkHtml = renderToStaticMarkup(
        createElement(CardFace, { card: RULE_BOX_POKEMON, density }),
      );
      expect(pkHtml).toContain(`data-card-print-id="${RULE_BOX_POKEMON.printId}"`);
      expect(pkHtml).toContain(RULE_BOX_POKEMON.name);
      expect(pkHtml).toContain("<svg");
      expectNoEmoji(pkHtml);

      if (density === "micro") {
        expect(pkHtml).not.toContain("EX / TERA");
        expect(pkHtml).not.toContain("2阶");
      } else {
        expect(pkHtml).toContain("EX / TERA");
        expect(pkHtml).toContain("2阶");
      }

      if (density === "medium") {
        expect(pkHtml).toContain("炼狱支配");
        expect(pkHtml).toContain("燃烧黑暗");
        expect(pkHtml).not.toContain("炽焰强袭");
      }
      if (density === "full") {
        expect(pkHtml).toContain("炽焰强袭");
        expect(pkHtml).toContain("TEST #002/100");
        expect(pkHtml).toContain("撤退 2");
      }
    }

    const expectedLabels = ["物品", "支援者", "道具", "竞技场"];
    TRAINER_CARDS.forEach((trainer, idx) => {
      const html = renderToStaticMarkup(
        createElement(CardFace, { card: trainer, density: "full" }),
      );
      expect(html).toContain(expectedLabels[idx]!);
      expect(html).toContain(trainer.trainerText!);
      expectNoEmoji(html);
    });

    const basicEnergyHtml = renderToStaticMarkup(
      createElement(CardFace, { card: BASIC_ENERGY, density: "medium" }),
    );
    expect(basicEnergyHtml).toContain("基本火能量");
    expect(basicEnergyHtml).toContain(">能量<");
    expectNoEmoji(basicEnergyHtml);

    const specialEnergyHtml = renderToStaticMarkup(
      createElement(CardFace, { card: SPECIAL_ENERGY, density: "full" }),
    );
    expect(specialEnergyHtml).toContain("特殊能量");
    expect(specialEnergyHtml).toContain(SPECIAL_ENERGY.energyText!);
    expectNoEmoji(specialEnergyHtml);
  });

  it("switches between real artwork <img> and SVG fallback based on artBaseUrl / artPrintId", () => {
    const withRealArt: CardPresentation = { ...BASIC_POKEMON, artPrintId: "cn:101" };
    const realImgHtml = renderToStaticMarkup(
      createElement(CardFace, {
        card: withRealArt,
        artBaseUrl: "https://cdn.example.invalid/cards",
        density: "medium",
      }),
    );
    expect(realImgHtml).toContain("<img");
    expect(realImgHtml).toContain('src="https://cdn.example.invalid/cards/cn/101.webp"');
    expect(realImgHtml).toContain('alt="小火龙"');

    const forcedFallbackHtml = renderToStaticMarkup(
      createElement(CardFace, {
        card: BASIC_POKEMON,
        artBaseUrl: "https://cdn.example.invalid/cards",
        density: "medium",
      }),
    );
    expect(forcedFallbackHtml).not.toContain("<img");
    expect(forcedFallbackHtml).toContain("<svg");
  });

  it("renders interactive state classes, evolution classes, condition classes, and ARIA labels", () => {
    const onClick = vi.fn();
    const hud: CardInPlayHud = {
      remainingHp: 210,
      maxHp: 330,
      energyCodes: [2],
      evolutionDepth: 3,
      statuses: ["sleep", "paralysis", "confusion"],
    };

    const html = renderToStaticMarkup(
      createElement(CardFace, {
        card: RULE_BOX_POKEMON,
        playable: true,
        selected: true,
        validTarget: true,
        dimmed: true,
        hud,
        onClick,
        className: "custom-slot",
      }),
    );

    expect(html).toContain('role="button"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('aria-label="喷火龙ex，剩余 HP 210/330"');
    expect(html).toContain("opd-target-pulse");
    expect(html).toContain("opd-card-interactive");
    expect(html).toContain("has-evo has-evo2");
    expect(html).toContain("cond-sleep cond-paralysis cond-confusion");
    expect(html).toContain("custom-slot");
    expect(html).toContain("opacity:0.52");
  });

  it("renders full fallback HUD with damage counter, HP bonus, energy groups, overflow, tools, and semantic z-index", () => {
    const hud: CardInPlayHud = {
      remainingHp: 70,
      maxHp: 330,
      hpBonus: 50,
      energyCodes: [2, 2, 3, 4, 5, 6],
      energyGroups: [
        { codes: [2, 2], label: "双火特殊能量" },
        { codes: [3] },
        { codes: [4] },
        { codes: [5] },
        { codes: [6] },
      ],
      toolCount: 1,
      toolsSuppressed: true,
      statuses: ["poison", "burn"],
    };

    const html = renderToStaticMarkup(
      createElement(CardFace, { card: RULE_BOX_POKEMON, hud, density: "medium" }),
    );

    expect(html).toContain('data-testid="damage-counter">-260<');
    expect(html).toContain('data-testid="hud-hp-text">70/330<');
    expect(html).toContain("+50");
    expect(html).toContain('data-testid="energy-card-group"');
    expect(html).toContain('title="双火特殊能量"');
    expect(html).toContain(">+1<");
    expect(html).toContain("道具封");
    expect(html).toContain("line-through");
    expect(html).toContain("var(--coral)");
    expect(html).toContain("z-index:var(--z-board-hud)");
    expect(html).not.toMatch(/z-index\s*:\s*6\b/);
    expectNoEmoji(html);
  });

  it("renders real-art HUD and compact bench HUD variants cleanly", () => {
    const realCard: CardPresentation = { ...RULE_BOX_POKEMON, artPrintId: "cn:102" };
    const realArtHtml = renderToStaticMarkup(
      createElement(CardFace, {
        card: realCard,
        artBaseUrl: "https://cdn.example.invalid/cards",
        hud: {
          remainingHp: 150,
          maxHp: 330,
          energyCodes: [2, 2],
          toolCount: 2,
          toolsSuppressed: false,
        },
      }),
    );
    expect(realArtHtml).toContain("opd-field-hud");
    expect(realArtHtml).toContain("has-attachments");
    expect(realArtHtml).toContain("opd-current-hp");
    expect(realArtHtml).toContain("道具 ×2");
    expect(realArtHtml).toContain("var(--yellow)");

    const compactFallbackHtml = renderToStaticMarkup(
      createElement(CardFace, {
        card: BASIC_POKEMON,
        hud: {
          remainingHp: 70,
          maxHp: 70,
          energyCodes: [2, 2, 3, 4],
          compactHpOnly: true,
        },
      }),
    );
    expect(compactFallbackHtml).toContain(">70<");
    expect(compactFallbackHtml).toContain(">+2<");
    expect(compactFallbackHtml).toContain("var(--mint)");
    expect(compactFallbackHtml).toContain("z-index:var(--z-board-hud)");
    expectNoEmoji(compactFallbackHtml);
  });
});
