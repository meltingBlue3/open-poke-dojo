import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CardBackSvg } from "../src/CardBackSvg.js";
import { CoinSvg } from "../src/CoinSvg.js";
import { AVATAR_OPTIONS, CARD_BACK_OPTIONS, COIN_OPTIONS } from "../src/cosmetics.js";
import { ATTRIBUTE_META, EnergyIcon, getAttributeMeta } from "../src/EnergyIcon.js";
import { StatusBadgeSvg, type SpecialStatusKind } from "../src/StatusBadgeSvg.js";
import { TrainerAvatar } from "../src/TrainerAvatar.js";
import { UiIcon, type UiIconName } from "../src/UiIcon.js";

const EMOJI_RE =
  /(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]|\uFE0F)/gu;

function expectPureSvgWithoutEmoji(markup: string): void {
  expect(markup).toContain("<svg");
  expect(markup).toContain("</svg>");
  expect(markup.match(EMOJI_RE)).toBeNull();
}

describe("EnergyIcon", () => {
  it("renders pure SVG with Chinese aria-label and zero Emoji for all 11 energy attributes", () => {
    const codes = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

    for (const code of codes) {
      const meta = ATTRIBUTE_META[code]!;
      const html = renderToStaticMarkup(createElement(EnergyIcon, { code, size: 20 }));
      expectPureSvgWithoutEmoji(html);
      expect(html).toContain('role="img"');
      expect(html).toContain(`aria-label="${meta.label}能量"`);
      expect(html).toContain(`fill="${meta.hex}"`);
      expect(html).toContain('width="20"');
      expect(html).toContain('height="20"');
    }
  });

  it("falls back to Colorless for unknown codes and renders segmented rings for multi-attribute energy", () => {
    expect(getAttributeMeta(999).key).toBe("colorless");

    const multiHtml = renderToStaticMarkup(
      createElement(EnergyIcon, { code: [1, 2, 3], size: 24 }),
    );
    expectPureSvgWithoutEmoji(multiHtml);
    expect(multiHtml).toContain('aria-label="草、火、水能量"');
    expect(multiHtml).toContain('stroke-dasharray="1 2"');
    expect(multiHtml).toContain('fill="white"');
  });
});

describe("StatusBadgeSvg", () => {
  it("renders pure SVG badges with Chinese labels and zero Emoji for all 5 special conditions", () => {
    const statuses: readonly [SpecialStatusKind, string][] = [
      ["poison", "中毒"],
      ["burn", "灼伤"],
      ["sleep", "睡眠"],
      ["paralysis", "麻痹"],
      ["confusion", "混乱"],
    ];

    for (const [status, label] of statuses) {
      const html = renderToStaticMarkup(createElement(StatusBadgeSvg, { status, size: 18 }));
      expectPureSvgWithoutEmoji(html);
      expect(html).toContain(`title="${label}"`);
      expect(html).toContain(`aria-label="${label}"`);
    }
  });
});

describe("Zero-Emoji pure SVG primitives sweep", () => {
  it("renders TrainerAvatar, CardBackSvg, CoinSvg, and UiIcon as pure SVG without Emoji", () => {
    for (const avatar of AVATAR_OPTIONS) {
      const html = renderToStaticMarkup(
        createElement(TrainerAvatar, { attribute: avatar.id, activeTurn: true }),
      );
      expectPureSvgWithoutEmoji(html);
      expect(html).toContain(`aria-label="${avatar.name}"`);
    }

    for (const back of CARD_BACK_OPTIONS) {
      const html = renderToStaticMarkup(
        createElement(CardBackSvg, { backId: back.id, highlighted: true }),
      );
      expectPureSvgWithoutEmoji(html);
      expect(html).toContain("opd-playable-glow");
    }

    for (const coin of COIN_OPTIONS) {
      for (const side of ["heads", "tails"] as const) {
        const html = renderToStaticMarkup(createElement(CoinSvg, { coinId: coin.id, side }));
        expectPureSvgWithoutEmoji(html);
        expect(html).toContain(side === "heads" ? "硬币正面" : "硬币反面");
      }
    }

    const sampleIcons: readonly UiIconName[] = [
      "home",
      "swords",
      "cards",
      "friends",
      "search",
      "filter",
      "close",
      "sparkles",
      "shield",
      "bolt",
    ];
    for (const name of sampleIcons) {
      const html = renderToStaticMarkup(createElement(UiIcon, { name, size: 18 }));
      expectPureSvgWithoutEmoji(html);
    }
  });
});
