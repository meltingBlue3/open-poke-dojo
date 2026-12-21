import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import type { PlayerPrompt } from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { example, opening } from "../../../packages/test-utils/src/index.js";
import { BattlePromptModals } from "../src/components/BattlePromptModals";

const pool = readPackage(
  readFileSync(new URL("../../../content/packages/cn-standard-7.2-c.json", import.meta.url)),
  (bytes) => createHash("sha256").update(bytes).digest("hex"),
);
vi.mock("../src/services/battleSession", () => ({
  useBattleSession: () => ({ catalog: pool.catalog }),
}));
const deck = (active: number) => [active, ...Array<number>(59).fill(21850)];
const state = opening({
  ...example(),
  content: pool.content,
  decks: { A: deck(20703), B: deck(17534) },
});
const envelope = buildBattleViewEnvelope(
  state,
  { role: "player", seat: "A" },
  "solo_mirror",
  () => "test",
);

function modal(choice: Partial<PlayerPrompt>, isMobile: boolean) {
  const prompt: PlayerPrompt = {
    seat: "A",
    generation: 1,
    kind: "select_cards",
    options: [],
    max: 1,
    ...choice,
  };
  return renderToStaticMarkup(
    createElement(BattlePromptModals, {
      seat: "A",
      envelope: { ...envelope, prompt },
      cardBackId: "classic-blue",
      isMobile,
      onSubmitDecision: () => {},
    }),
  );
}

for (const isMobile of [false, true]) {
  test.each([
    ["recover_hand", "弃牌区回收", "回收到手牌"],
    ["recover_deck", "弃牌区回收", "洗回牌库"],
    ["bench_from_discard", "弃牌区选择", "放入备战区"],
    ["any", "弃牌区选择", "确认选择"],
  ])(
    `discard prompt %s describes the destination on ${isMobile ? "mobile" : "desktop"}`,
    (filterDesc, title, confirm) => {
      const dialog = modal({ zone: "discard", filterDesc }, isMobile);
      expect(dialog).toContain(`aria-label="${title}"`);
      expect(dialog).toContain(confirm);
      expect(dialog).not.toContain("检索");
    },
  );
  test(`deck, bench and opposing attack options are distinguishable on ${isMobile ? "mobile" : "desktop"}`, () => {
    expect(modal({ zone: "deck" }, isMobile)).toContain("确认检索");
    expect(modal({ zone: "bench", filterDesc: "evolve_bench" }, isMobile)).toContain(
      "选择要进化的备战宝可梦",
    );
    expect(
      modal({ zone: "deck", filterDesc: "evolve_from_deck", targetBench: 1 }, isMobile),
    ).toContain("备战 2 · 选择进化卡");
    const copy = modal(
      { kind: "resolve", reason: "copy_attack", options: ["D1791", "D1792"] },
      isMobile,
    );
    expect(copy).toContain("小哀怨");
    expect(copy).toContain("咬住");
    expect(copy).not.toMatch(/D1791|D1792|copy_attack/);
  });
}
