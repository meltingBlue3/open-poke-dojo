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
).profiles.standard!;
vi.mock("../src/services/battleSession", () => ({
  useBattleSession: () => ({ catalog: pool.catalog }),
}));
const deck = (active: string) => [active, ...Array<string>(59).fill("cn:21850")];
const state = opening({
  ...example(),
  content: pool.content,
  decks: { A: deck("cn:20703"), B: deck("cn:17534") },
});
const envelope = buildBattleViewEnvelope(
  state,
  { role: "player", seat: "A" },
  "solo_mirror",
  () => "test",
);

function modal(
  choice: Partial<PlayerPrompt>,
  isMobile: boolean,
  viewOverrides?: Partial<typeof envelope.view>,
) {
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
      envelope: {
        ...envelope,
        prompt,
        view: viewOverrides ? { ...envelope.view, ...viewOverrides } : envelope.view,
      },
      cardBackId: "classic-blue",
      isMobile,
      onSubmitDecision: () => {},
    }),
  );
}

test.each([false, true])(
  "private reorder prompt displays cards and discard count labels (mobile=%s)",
  (mobile) => {
    const prints = ["cn:20703", "cn:17534", "cn:21850"];
    const reorder = modal(
      {
        kind: "choose_order",
        zone: "deck",
        reason: "reorder_top",
        options: [0, 1, 2],
        max: 3,
        targetSeat: "B",
        candidates: prints.map((print, i) => ({ print, searchRef: "deck-B-1-0-" + i })),
      },
      mobile,
    );
    expect(reorder).toContain("重排牌库顶");
    expect(reorder).toContain("牌库最上方");
    expect(reorder.match(/放大概览/g)).toHaveLength(3);
    for (const print of prints) expect(reorder).toContain(pool.catalog[print]!.name);
    expect(reorder).toContain("确认牌库顺序");
    const legacy = modal({ kind: "choose_order", options: [0, 1], max: 2 }, mobile);
    expect(legacy).toContain("效果分支 #1");
    expect(legacy).toContain("确认结算顺序");
    const count = modal(
      { kind: "choose_option", reason: "discard_top_count", options: [0, 1, 2] },
      mobile,
    );
    expect(count).toContain("弃置 0 张");
    expect(count).toContain("弃置 2 张");
  },
);
