import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import type { PlayerPrompt } from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { example, opening } from "../../../packages/test-utils/src/index.js";
import { BattlePromptModals } from "../src/components/BattlePromptModals";
import {
  CardSearchPromptModal,
  type CardSearchCandidate,
} from "../src/components/battle/prompts/CardSearchPromptModal";
import {
  candidateDisabledReason,
  computePickedPlaceholderCount,
  filterAndSortCandidates,
  promptStateKey,
  selectionHint,
  toggleCardSearchRef,
} from "../src/components/battle/prompts/cardSearchHelpers";
import { hitBattleCard } from "../src/hooks/battle/battleCardHit";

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

function renderModal(choice: Partial<PlayerPrompt>, isMobile = false, sourcePrint?: string) {
  const prompt: PlayerPrompt = {
    seat: "A",
    generation: 5,
    kind: "select_cards",
    zone: "deck",
    options: ["c0", "c1"],
    candidates: [
      { searchRef: "c0", print: "cn:20703" },
      { searchRef: "c1", print: "cn:17534" },
      { searchRef: "c2", print: "cn:21850" },
    ],
    min: 0,
    max: 1,
    allowZero: true,
    ...choice,
  };
  return renderToStaticMarkup(
    createElement(BattlePromptModals, {
      seat: "A",
      envelope: {
        ...envelope,
        prompt,
        view: sourcePrint ? { ...envelope.view, promptMeta: { sourcePrint } } : envelope.view,
      },
      cardBackId: "classic-blue",
      isMobile,
      onSubmitDecision: () => {},
    }),
  );
}

describe("CardSearchPromptModal redesign", () => {
  test("removes redundant settlement subtitle while keeping genuine mechanical hints", () => {
    const html = renderModal({ filterDesc: "pokemon" }, false, "cn:20703");
    expect(html).not.toContain("确认后将自动结算");
    expect(html).not.toContain("选中后：");
    expect(html).not.toContain("已选 0 张");
    expect(html).toContain('aria-label="检索宝可梦"');
    expect(html).toContain(pool.catalog["cn:20703"]!.name);

    expect(
      selectionHint(
        {
          seat: "A",
          generation: 1,
          kind: "select_cards",
          zone: "deck",
          options: ["a"],
          min: 0,
          max: 1,
        },
        [],
      ),
    ).toBeNull();
    expect(
      selectionHint(
        {
          seat: "A",
          generation: 1,
          kind: "select_cards",
          zone: "deck",
          filterDesc: "attach_distinct_energy",
          options: ["a"],
          min: 0,
          max: 2,
        },
        [],
      ),
    ).toBe("每种属性最多 1 张");
  });

  test("pre-renders top picked card zone with placeholder slots from 0 selected and handles max=0 cleanly", () => {
    for (const isMobile of [false, true]) {
      const oneSlot = renderModal({ min: 0, max: 1 }, isMobile);
      expect(oneSlot).toContain('data-testid="search-picked-zone"');
      expect(oneSlot).toContain('data-testid="search-picked-count"');
      expect(oneSlot).toContain("已选卡牌 (0/1)");
      expect(oneSlot).not.toContain("<input");
      expect(oneSlot.match(/data-testid="search-picked-placeholder"/g)?.length).toBe(1);

      const twoSlots = renderModal({ min: 0, max: 2 }, isMobile);
      expect(twoSlots.match(/data-testid="search-picked-placeholder"/g)?.length).toBe(2);

      const empty = renderModal({ min: 0, max: 0, exact: 0, options: [] }, isMobile);
      expect(empty).not.toContain('data-testid="search-picked-zone"');
      expect(empty).toContain('data-testid="search-empty-notice"');
      expect(empty).toContain("当前没有符合条件的卡牌");
      expect(empty).not.toContain("可选 0 张");
    }
    expect(computePickedPlaceholderCount(0, 1)).toBe(1);
    expect(computePickedPlaceholderCount(1, 1)).toBe(0);
    expect(computePickedPlaceholderCount(1, 3)).toBe(2);
    expect(computePickedPlaceholderCount(0, 6)).toBe(3);
    expect(computePickedPlaceholderCount(4, 6)).toBe(1);
    expect(computePickedPlaceholderCount(6, 6)).toBe(0);
  });

  test("single-select switches directly while multi-select keeps capped or conflicting cards disabled in selectable grid", () => {
    const singlePrompt: PlayerPrompt = {
      seat: "A",
      generation: 2,
      kind: "select_cards",
      zone: "deck",
      options: ["c0", "c1"],
      min: 0,
      max: 1,
      allowZero: true,
    };
    expect(toggleCardSearchRef(singlePrompt, ["c0"], "c1")).toEqual(["c1"]);
    expect(toggleCardSearchRef(singlePrompt, ["c1"], "c1")).toEqual([]);
    expect(candidateDisabledReason(singlePrompt, ["c0"], "c1")).toBeNull();

    const bucketPrompt: PlayerPrompt = {
      seat: "A",
      generation: 3,
      kind: "select_cards",
      zone: "deck",
      filterDesc: "attach_distinct_energy",
      options: ["w1", "w2", "p1"],
      candidates: [
        { searchRef: "w1", print: "cn:21850", bucket: "energy_3" },
        { searchRef: "w2", print: "cn:21850", bucket: "energy_3" },
        { searchRef: "p1", print: "cn:20703", bucket: "energy_5" },
        { searchRef: "other", print: "cn:17534" },
      ],
      min: 0,
      max: 2,
      allowZero: true,
    };
    expect(candidateDisabledReason(bucketPrompt, ["w1"], "w2")).toBe("本类已满");
    expect(candidateDisabledReason(bucketPrompt, ["w1"], "p1")).toBeNull();
    expect(candidateDisabledReason(bucketPrompt, ["w1", "p1"], "w2")).toBe("已达上限");

    const html = renderToStaticMarkup(
      createElement(CardSearchPromptModal, {
        prompt: bucketPrompt,
        selfPlayer: envelope.view.players.A,
        catalog: pool.catalog,
        isMobile: false,
        dialogRef: { current: null },
        category: "all",
        sortByName: false,
        selectedStrings: ["w1"],
        candidates: bucketPrompt.candidates!.map((c) => ({
          searchRef: c.searchRef,
          print: c.print,
          fallbackLabel: c.searchRef,
        })),
        peekButton: null,
        onChangeCategory: () => {},
        onToggleSortByName: () => {},
        onToggleRef: () => {},
        onSubmitDecision: () => {},
      }),
    );
    expect(html).toContain('data-disabled="true"');
    expect(html).toContain("本类已满");
    expect(html).toContain("符合条件的可选卡牌 (2)");
    expect(html).toContain("其他卡牌 (1)");
  });

  test("supports category filter and optional sort-by-name while keeping default deck order", () => {
    const prints = Object.values(pool.catalog);
    const pokemon = prints.find((c) => c.category === "pokemon")!;
    const energy = pool.catalog["cn:21850"]!;
    const trainer = prints.find((c) => c.category === "trainer")!;
    const candidates: CardSearchCandidate[] = [
      { searchRef: "e1", print: energy.printId, fallbackLabel: "e1" },
      { searchRef: "t1", print: trainer.printId, fallbackLabel: "t1" },
      { searchRef: "p1", print: pokemon.printId, fallbackLabel: "p1" },
    ];
    const defaultOrder = filterAndSortCandidates(candidates, pool.catalog, new Set(), "all", false);
    expect(defaultOrder.map((c) => c.searchRef)).toEqual(["e1", "t1", "p1"]);

    const sortedOrder = filterAndSortCandidates(candidates, pool.catalog, new Set(), "all", true);
    expect(sortedOrder.map((c) => c.searchRef)).toEqual(["p1", "t1", "e1"]);

    const trainersOnly = filterAndSortCandidates(
      candidates,
      pool.catalog,
      new Set(),
      "trainer",
      false,
    );
    expect(trainersOnly.map((c) => c.searchRef)).toEqual(["t1"]);
  });

  test("non-search attachment prompts use explicit labels and promptStateKey ignores identical refreshes", () => {
    const detachHtml = renderModal({
      zone: "attachment",
      filterDesc: "discard_attached_energy",
      min: 0,
      max: 2,
    });
    expect(detachHtml).toContain("弃置附着能量");
    expect(detachHtml).not.toContain("检索卡牌");

    const p1: PlayerPrompt = {
      seat: "A",
      generation: 7,
      kind: "select_cards",
      zone: "deck",
      options: ["a", "b"],
      min: 0,
      max: 1,
    };
    const p2: PlayerPrompt = { ...p1, options: ["a", "b"] };
    const p3: PlayerPrompt = { ...p1, generation: 8 };
    expect(promptStateKey(p1)).toBe(promptStateKey(p2));
    expect(promptStateKey(p1)).not.toBe(promptStateKey(p3));
  });

  test("hitBattleCard only matches cards inside .mat so search modals are never swallowed by board gestures", () => {
    const modalFace = {
      dataset: { cardPrintId: "cn:20703" },
      closest: (sel: string) => (sel === ".mat" ? null : modalFace),
    } as unknown as HTMLElement;
    const matFace = {
      dataset: { cardPrintId: "cn:20703" },
      closest: (sel: string) => (sel === ".mat" ? {} : matFace),
    } as unknown as HTMLElement;

    expect(hitBattleCard(modalFace, pool.catalog)).toBeNull();
    expect(hitBattleCard(matFace, pool.catalog)?.print).toBe("cn:20703");
  });
});
