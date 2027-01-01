import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import type { EffectNode, MatchState, PlayerPrompt } from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { example, opening } from "../../../packages/test-utils/src/index.js";
import { BattlePromptModals } from "../src/components/BattlePromptModals";
import { BattleAuxModals } from "../src/components/battle/BattleAuxModals";
import { resolveDecisionPresentation } from "../src/components/battle/prompts/decisionPresentation";
import { PreMatchOrderStage } from "../src/components/prematch/PreMatchOrderStage";
import type { PreMatchModel } from "../src/components/prematch/usePreMatchState";
import {
  describeBoardPromptTitle,
  describePeekSummary,
} from "../src/components/battle/battleTypes";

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

for (const isMobile of [false, true]) {
  test.each([
    ["recover_hand", "弃牌区回收", "回收到手牌"],
    ["recover_deck", "弃牌区回收", "洗回牌库"],
    ["bench_from_discard", "弃牌区选择", "放入备战区"],
    ["any", "弃牌区选择", "确认选择"],
  ])(
    `discard prompt %s describes the destination on ${isMobile ? "mobile" : "desktop"}`,
    (filterDesc, title, confirm) => {
      const dialog = modal({ zone: "discard", filterDesc, min: 1 }, isMobile);
      expect(dialog).toContain(`aria-label="${title}"`);
      expect(dialog).toContain(confirm);
      expect(dialog).not.toContain("检索");
    },
  );
  test(`deck, bench and opposing attack options are distinguishable on ${isMobile ? "mobile" : "desktop"}`, () => {
    expect(modal({ zone: "deck", min: 1 }, isMobile)).toContain("确认检索");
    const optional = modal({ zone: "deck", min: 0, allowZero: true }, isMobile);
    expect(optional).toContain("不选择");
    expect(optional).toContain('data-intent="secondary"');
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

for (const mobile of [false, true]) {
  test(`top cards show the exact pick count and the correct destination on ${mobile ? "mobile" : "desktop"}`, () => {
    const candidates = ["cn:20703", "cn:17534", "cn:21850", "cn:20703", "cn:21850"].map(
      (print, i) => ({
        print,
        searchRef: "c" + i,
      }),
    );
    const dialog = modal(
      {
        zone: "deck",
        filterDesc: "look_lost",
        min: 3,
        max: 3,
        exact: 3,
        candidates,
        options: candidates.map((x) => x.searchRef),
      },
      mobile,
    );
    expect(dialog).toContain("look-top-strip");
    expect(dialog).toContain("选择 3 张");
    expect(dialog).toContain("放逐区");
    expect(dialog).not.toContain("牌库底");
    expect(modal({ zone: "deck", filterDesc: "look_item" }, mobile)).toContain("选择物品");
    expect(modal({ zone: "deck", filterDesc: "attach_top_energy" }, mobile)).toContain(
      "其余加入手牌",
    );
    expect(modal({ zone: "deck", filterDesc: "attach_distinct_energy" }, mobile)).toContain(
      "每种属性最多 1 张",
    );
  });
  test(`private prizes, costs and field targets have explicit labels on ${mobile ? "mobile" : "desktop"}`, () => {
    const prizes = modal(
      {
        zone: "prizes",
        filterDesc: "exchange_prize",
        min: 0,
        allowZero: true,
        candidates: [{ searchRef: "p", print: "cn:21850" }],
      },
      mobile,
    );
    expect(prizes).toContain("查看奖赏卡");
    expect(prizes).toContain("仅重洗");
    expect(prizes).toContain("基本超能量");
    expect(prizes).not.toMatch(/deck-search-confirm-btn" disabled/);
    expect(modal({ zone: "hand", filterDesc: "lost_cost" }, mobile)).toContain("放逐手牌");
    expect(modal({ zone: "hand", filterDesc: "energy_cost" }, mobile)).toContain("弃置能量");
    const targets = modal(
      {
        zone: "field",
        filterDesc: "field_lost_zone",
        options: ["s", "a", "b"],
        candidates: [
          { searchRef: "s", print: "cn:20703", owner: "B" },
          { searchRef: "a", print: "cn:20703", owner: "A", host: 0 },
          { searchRef: "b", print: "cn:20703", owner: "B", host: 2 },
        ],
      },
      mobile,
    );
    for (const location of ["对手 · 竞技场", "我方 · 战斗场", "对手 · 备战 2", "放入放逐区"])
      expect(targets).toContain(location);
    expect(
      modal({ zone: "discard", filterDesc: "bench_from_discard", targetSeat: "B" }, mobile),
    ).toContain("对手备战区");
    expect(
      modal({ zone: "attachment", filterDesc: "discard_energy_units", requiredUnits: 2 }, mobile),
    ).toContain("0/2 个能量");
  });
  test(`choice buttons identify the opposing attack and the optional search on ${mobile ? "mobile" : "desktop"}`, () => {
    const dialog = modal(
      {
        kind: "choose_option",
        reason: "lock_attack",
        options: [0, 1],
        attackNames: ["撕裂", "巨龙强风"],
      },
      mobile,
    );
    expect(dialog).toContain("巨龙强风");
    expect(dialog).not.toContain("lock_attack");
    expect(
      modal({ kind: "choose_option", reason: "optional_search", options: [0, 1] }, mobile),
    ).toContain("不发动");

    const stadiumPrint = Object.values(pool.catalog).find(
      (c) => c.category === "trainer" && c.subtype === "stadium",
    )!;
    const stadiumChoice = modal(
      { kind: "choose_option", reason: "optional_stadium_discard", options: [0, 1] },
      mobile,
      { stadium: { print: stadiumPrint.printId, owner: "B", toolsSuppressed: false } },
    );
    expect(stadiumChoice).toContain(`保留「${stadiumPrint.name}」`);
    expect(stadiumChoice).toContain(`弃置「${stadiumPrint.name}」`);
    expect(stadiumChoice).not.toContain("选项 1");

    const shuffleChoice = modal(
      { kind: "choose_option", reason: "optional_shuffle_source", options: [0, 1] },
      mobile,
    );
    expect(shuffleChoice).toContain("备战区为空");

    const swapTray = modal(
      { zone: "hand", filterDesc: "swap_hand_deck_top", exact: 1, min: 1, max: 1 },
      mobile,
      { promptMeta: { sourcePrint: "cn:20703" } },
    );
    expect(swapTray).toContain("与牌库顶互换");
    expect(swapTray).toContain("确认互换");
    expect(swapTray).toContain(pool.catalog["cn:20703"]!.name);

    const discardCostTray = modal(
      { zone: "hand", filterDesc: "discard_cost", exact: 1, min: 1, max: 1 },
      mobile,
    );
    expect(discardCostTray).toContain("弃置手牌（费用）");
    expect(discardCostTray).toContain("确认弃置");

    const itemCostTray = modal(
      { zone: "hand", filterDesc: "item_cost", exact: 1, min: 1, max: 1 },
      mobile,
    );
    expect(itemCostTray).toContain("弃置物品（费用）");
    expect(itemCostTray).toContain("确认弃置");
  });
}

for (const mobile of [false, true]) {
  test(`historical TAG TEAM prompts describe extra fees by option value and every search destination on ${mobile ? "mobile" : "desktop"}`, () => {
    const choice = { kind: "choose_option", reason: "additional_discard_cost" } as const;
    const both = modal({ ...choice, options: [0, 1] }, mobile);
    expect(both).toContain(">不支付额外费用<");
    expect(both).toContain(">支付额外费用<");
    expect(both).not.toContain("选项 1");
    const paidOnly = modal({ ...choice, options: [1] }, mobile);
    expect(paidOnly).toContain("当前只能执行追加效果");
    expect(paidOnly).toContain(">支付额外费用<");
    expect(paidOnly).not.toContain("不支付额外费用");

    const returned = modal(
      { zone: "hand", filterDesc: "return_pokemon_cost", exact: 1, min: 1 },
      mobile,
    );
    expect(returned).toContain("选择要放回牌库的宝可梦");
    expect(returned).toContain(">放回牌库<");
    expect(returned).not.toContain("确认弃置");

    const tag = modal(
      { zone: "deck", filterDesc: "tag_team", min: 0, allowZero: true, max: 2 },
      mobile,
    );
    expect(tag).toContain("联手宝可梦或联手支援者");
    expect(tag).toContain("不选择");
    expect(modal({ zone: "deck", filterDesc: "tag_team", min: 1, max: 2 }, mobile)).toContain(
      "加入手牌",
    );

    const distinct = modal(
      {
        zone: "deck",
        filterDesc: "distinct_pokemon_types",
        min: 0,
        max: 3,
        allowZero: true,
        candidates: [
          { print: "cn:20703", searchRef: "p1", bucket: "pokemon_type_5" },
          { print: "cn:17534", searchRef: "p2", bucket: "pokemon_type_5" },
        ],
        options: ["p1", "p2"],
      },
      mobile,
    );
    expect(distinct).toContain("属性各不相同的宝可梦");
    expect(distinct).toContain("每种属性最多 1 张");

    expect(modal({ zone: "deck", filterDesc: "evolve_from_deck" }, mobile)).toContain("确认进化");
    expect(
      modal(
        { kind: "select_target", reason: "evolve_from_deck_target", options: ["A-1-0"] },
        mobile,
      ),
    ).toContain("选择己方要进化的宝可梦");
  });
  test(`moving identically printed energy shows distinct host positions and never calls it discard on ${mobile ? "mobile" : "desktop"}`, () => {
    const moved = modal(
      {
        zone: "attachment",
        filterDesc: "move_basic_energy",
        exact: 1,
        min: 1,
        candidates: [
          { print: "cn:21850", searchRef: "move-energy-A-1-0", owner: "A", host: 0 },
          { print: "cn:21850", searchRef: "move-energy-A-1-1", owner: "A", host: 2 },
        ],
        options: ["move-energy-A-1-0", "move-energy-A-1-1"],
      },
      mobile,
    );
    expect(moved).toContain("选择要转移的基本能量");
    expect(moved).toContain("我方 · 战斗场");
    expect(moved).toContain("我方 · 备战 2");
    expect(moved).not.toContain("弃置附着能量");
    expect(
      modal({ kind: "select_target", reason: "energy_move_target", options: ["A-1-0"] }, mobile),
    ).toContain("选择接收转移能量的己方宝可梦");
  });
}

test("historical board-direct labels and peek summaries preserve the action and destination", () => {
  const pick: PlayerPrompt = {
    seat: "A",
    generation: 1,
    kind: "select_target",
    options: ["A-1-0"],
    max: 1,
  };
  expect(
    describeBoardPromptTitle(
      { ...pick, reason: "evolve_from_deck_target" },
      envelope,
      pool.catalog,
    ),
  ).toContain("作为进化目标");
  expect(
    describeBoardPromptTitle({ ...pick, reason: "energy_move_target" }, envelope, pool.catalog),
  ).toContain("接收转移的能量");
  const peek = (filterDesc: string, zone: NonNullable<PlayerPrompt["zone"]>) =>
    describePeekSummary(
      { ...pick, kind: "select_cards", filterDesc, zone },
      0,
      pool.catalog,
      envelope,
    );
  expect(peek("return_pokemon_cost", "hand")).toContain("放回牌库");
  expect(peek("move_basic_energy", "attachment")).toContain("转移附着能量");
  expect(peek("distinct_pokemon_types", "deck")).toContain("不同属性");
});

for (const mobile of [false, true]) {
  test(`public Prize slot is distinguishable on reveal, discard, and regular prize pick (mobile ${mobile})`, () => {
    const players = {
      ...envelope.view.players,
      A: { ...envelope.view.players.A, faceUpPrizes: ["cn:20703", null, null, null, null, null] },
    };
    for (const prizeAction of ["reveal", "discard", undefined] as const) {
      const choice: Partial<PlayerPrompt> = prizeAction
        ? {
            kind: "choose_option",
            options: prizeAction === "reveal" ? [1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5],
          }
        : { kind: "prize", options: [0, 1, 2, 3, 4, 5], exact: 1 };
      const view = modal(choice, mobile, {
        players,
        promptMeta: prizeAction ? { prizeAction } : null,
      });
      expect(view).toContain("opd-card-face");
      expect(view).toContain('data-testid="prize-slot-btn-0"');
      expect(view).toContain(
        prizeAction === "reveal"
          ? "公开一张反面奖赏卡"
          : prizeAction === "discard"
            ? "弃置一张奖赏卡"
            : "翻开奖赏卡",
      );
    }
  });
  test(`prize Energy targeting uses the presentation reason (mobile ${mobile})`, () => {
    const html = modal(
      { kind: "select_target", reason: "burst_energy_target", options: ["A-1-0"] },
      mobile,
      { promptMeta: { reason: "attach_prize_energy" } },
    );
    expect(html).toContain("选择获得奖赏能量的宝可梦");
    expect(html).not.toContain("burst_energy_target");
  });
  test(`Stellar Wish distinguishes trainer selection from putting the remainder on the bottom (mobile ${mobile})`, () => {
    const view = modal(
      {
        zone: "deck",
        filterDesc: "look_trainer",
        options: ["deck-A-1-0"],
        candidates: [{ searchRef: "deck-A-1-0", print: "cn:20703" }],
      },
      mobile,
    );
    expect(view).toContain("其余卡牌洗回牌库");
    expect(view).not.toContain("牌库底");
  });
}

test.each([false, true])(
  "deck destination labels and private top-card choice are explicit (mobile=%s)",
  (mobile) => {
    const top = {
      zone: "deck" as const,
      min: 0,
      max: 1,
      allowZero: true,
      options: ["top"],
      candidates: [{ searchRef: "top", print: "cn:21850" }],
    };
    const choose = modal({ ...top, filterDesc: "look_choose_discard_draw" }, mobile);
    expect(choose).toContain("look-top-strip");
    expect(choose).toContain("look-top-discard-draw-btn");
    expect(choose).toContain("弃置并补抽 1 张");
    expect(choose).toContain("加入手牌");
    expect(choose).toContain("基本超能量");
    expect(choose).toContain('data-decision-mode="symmetric"');
    expect(choose).not.toContain('data-action-intent="primary"');
    const generator = modal({ ...top, filterDesc: "attach_top_energy_shuffle" }, mobile);
    expect(generator).toContain("其余洗回牌库");
    expect(generator).not.toContain("其余加入手牌");
    const deckTop = modal({ ...top, filterDesc: "search_deck_top" }, mobile);
    expect(deckTop).toContain("展示所选牌，洗切余牌后置于牌库顶");
    expect(deckTop).toContain("不选择");
    expect(
      modal({ ...top, filterDesc: "search_deck_top", min: 1, allowZero: false }, mobile),
    ).toContain("确认并重洗余牌");
  },
);

describe("Phase 2 battle decision presentation & sibling UX fixes", () => {
  for (const mobile of [false, true]) {
    test(`optional prompts render asymmetric confirm hierarchy with primary before ghost and source card (${mobile ? "mobile" : "desktop"})`, () => {
      const reasons = [
        "optional_named_ability",
        "optional_search",
        "optional_energy",
        "optional_inspect_bench",
        "optional_draw",
        "optional_effect",
      ] as const;

      for (const reason of reasons) {
        const html = modal({ kind: "choose_option", reason, options: [0, 1] }, mobile, {
          promptMeta: { sourcePrint: "cn:20703", reason },
        });
        expect(html).toContain('data-decision-mode="confirm"');
        expect(html).toContain('data-decision-tone="default"');
        expect(html).toContain('data-testid="prompt-source-card"');
        expect(html).toContain(pool.catalog["cn:20703"]!.name);
        const primaryPos = html.indexOf('data-action-intent="primary"');
        const ghostPos = html.indexOf('data-action-intent="ghost"');
        expect(primaryPos).toBeGreaterThan(-1);
        expect(ghostPos).toBeGreaterThan(primaryPos);
        expect(html).not.toContain(reason);
        expect(html).not.toContain("选项 1");
      }
    });

    test(`empty-bench optional_shuffle_source uses danger tone with safe option before danger option (${mobile ? "mobile" : "desktop"})`, () => {
      const dangerHtml = modal(
        { kind: "choose_option", reason: "optional_shuffle_source", options: [0, 1] },
        mobile,
        { promptMeta: { sourcePrint: "cn:20703" } },
      );
      expect(dangerHtml).toContain('data-decision-mode="confirm"');
      expect(dangerHtml).toContain('data-decision-tone="danger"');
      const stayPos = dangerHtml.indexOf("留在场上");
      const shuffleLossPos = dangerHtml.indexOf("洗回牌库（将判负）");
      expect(stayPos).toBeGreaterThan(-1);
      expect(shuffleLossPos).toBeGreaterThan(stayPos);
      const secondaryPos = dangerHtml.indexOf('data-action-intent="secondary"');
      const dangerPos = dangerHtml.indexOf('data-action-intent="danger"');
      expect(secondaryPos).toBeGreaterThan(-1);
      expect(dangerPos).toBeGreaterThan(secondaryPos);

      const liveActive = envelope.view.players.A.active!;
      const safeHtml = modal(
        { kind: "choose_option", reason: "optional_shuffle_source", options: [0, 1] },
        mobile,
        {
          players: {
            ...envelope.view.players,
            A: { ...envelope.view.players.A, bench: [liveActive] },
          },
        },
      );
      expect(safeHtml).toContain('data-decision-mode="symmetric"');
      expect(safeHtml).not.toContain('data-decision-tone="danger"');
    });

    test(`reroll and resolve prompts localize all tokens and catalog printIds cleanly (${mobile ? "mobile" : "desktop"})`, () => {
      const rerollHtml = modal(
        { kind: "resolve", reason: "reroll", options: ["keep", "reroll"] },
        mobile,
        { provisionalCoins: [true, false] },
      );
      expect(rerollHtml).toContain("硬币重掷判定");
      expect(rerollHtml).toContain('data-decision-mode="symmetric"');
      expect(rerollHtml).toContain("保持当前结果");
      expect(rerollHtml).toContain("发动重掷");
      expect(rerollHtml).not.toContain("选项 1（keep）");
      expect(rerollHtml).not.toMatch(/\bkeep\b/);

      const designationHtml = modal(
        { kind: "resolve", reason: "designation", options: ["heads", "tails", "decline"] },
        mobile,
      );
      expect(designationHtml).toContain("正面");
      expect(designationHtml).toContain("反面");
      expect(designationHtml).toContain("不发动 / 保持原状");
      expect(designationHtml).not.toMatch(/\b(heads|tails|decline)\b/);

      const borrowHtml = modal(
        { kind: "resolve", reason: "borrow", options: ["decline", "cn:20703"] },
        mobile,
      );
      expect(borrowHtml).toContain(pool.catalog["cn:20703"]!.name);
      expect(borrowHtml).toContain("不发动 / 保持原状");
      expect(borrowHtml).not.toContain("cn:20703）");
    });

    test(`BattleAuxModals uses danger ConfirmDialog for concede and default ConfirmDialog for attack (${mobile ? "mobile" : "desktop"})`, () => {
      const baseProps = {
        isMobile: mobile,
        isSpectator: false,
        catalog: pool.catalog,
        selfPlayer: envelope.view.players.A,
        logs: [],
        logFilter: "全部",
        onChangeLogFilter: () => {},
        sidebarTab: "detail" as const,
        onChangeSidebarTab: () => {},
        mobileSheetOpen: false,
        onCloseMobileSheet: () => {},
        inspectorEl: null,
        costTrayCardRef: null,
        costTrayDiscards: [],
        requiredCostDiscards: 0,
        matchingCostAction: undefined,
        onToggleCostDiscard: () => {},
        onCancelCostTray: () => {},
        onConfirmCostTray: () => {},
        zoneModal: null,
        onCloseZoneModal: () => {},
        legalActions: [],
        animationSpeed: "standard" as const,
        askAttack: false,
        aim: false,
        onSetSystem: () => {},
        onClearSystemAndAttack: () => {},
        onToggleFastAnim: () => {},
        onToggleAskAttack: () => {},
        onToggleAim: () => {},
        onConcede: () => {},
        onFireAction: () => {},
        onZoomCard: () => {},
      };

      const concedeHtml = renderToStaticMarkup(
        createElement(BattleAuxModals, {
          ...baseProps,
          system: "concede",
          confirmAttack: null,
        }),
      );
      expect(concedeHtml).toContain('data-confirm-tone="danger"');
      expect(concedeHtml).toContain('data-intent="danger"');
      expect(concedeHtml).not.toContain('data-intent="primary"');
      expect(concedeHtml).toContain('data-testid="confirm-battle-action"');
      expect(concedeHtml).toContain("投降后本局将立即判负，无法撤销。");

      const attackHtml = renderToStaticMarkup(
        createElement(BattleAuxModals, {
          ...baseProps,
          system: null,
          confirmAttack: { kind: "attack", attack: "D1791" },
        }),
      );
      expect(attackHtml).toContain('data-confirm-tone="default"');
      expect(attackHtml).toContain('data-intent="primary"');
      expect(attackHtml).not.toContain('data-intent="danger"');
      expect(attackHtml).toContain('data-testid="confirm-battle-action"');
      expect(attackHtml).toContain("使用招式");

      const settingsHtml = renderToStaticMarkup(
        createElement(BattleAuxModals, {
          ...baseProps,
          isTouchInput: true,
          system: "settings",
          confirmAttack: null,
        }),
      );
      expect(settingsHtml).toContain('aria-label="对战设置"');
      expect(settingsHtml).toContain('data-modal-size="sm"');
      expect(settingsHtml).toContain('data-testid="settings-concede-btn"');
      expect(settingsHtml).toContain('data-intent="danger"');

      const costTrayHtml = renderToStaticMarkup(
        createElement(BattleAuxModals, {
          ...baseProps,
          costTrayCardRef: "hand-card-1",
          costTrayDiscards: [],
          requiredCostDiscards: 2,
          system: null,
          confirmAttack: null,
        }),
      );
      expect(costTrayHtml).toContain('data-testid="ultra-ball-discard-tray"');
      expect(costTrayHtml).toContain('data-intent="ghost"');
      expect(costTrayHtml).toContain('data-intent="primary"');
      expect(costTrayHtml).not.toContain("prompt-primary-btn");
    });

    test(`GenericPromptFallbacks render via ModalDialog, DecisionActions, and Button (${mobile ? "mobile" : "desktop"})`, () => {
      const liveActive = envelope.view.players.A.active!;
      const promoteHtml = modal({ kind: "promote", options: [0] }, mobile, {
        players: {
          ...envelope.view.players,
          A: { ...envelope.view.players.A, bench: [liveActive] },
        },
      });
      expect(promoteHtml).toContain('data-testid="promote-modal"');
      expect(promoteHtml).toContain('aria-label="选择备战宝可梦上场"');
      expect(promoteHtml).toContain('data-modal-size="md"');

      const targetHtml = modal(
        { kind: "select_target", options: ["A:active:0", "B:active:0"] },
        mobile,
      );
      expect(targetHtml).toContain('data-testid="select-target-modal"');
      expect(targetHtml).toContain('data-decision-mode="symmetric"');
      expect(targetHtml).not.toContain("prompt-option-btn");

      const allocHtml = modal(
        { kind: "allocate_counters", options: ["B:active:0"], total: 2, maxPerTarget: 2 },
        mobile,
      );
      expect(allocHtml).toContain('aria-label="分配伤害指示物"');
      expect(allocHtml).toContain('data-intent="primary"');
      expect(allocHtml).not.toContain("prompt-primary-btn");
    });

    test(`PreMatchOrderStage renders symmetric first/second decision actions (${mobile ? "mobile" : "desktop"})`, () => {
      const mockModel = {
        isMobile: mobile,
        account: { cosmetics: { coinId: "classic-gold" } },
        dispatchBattleDecision: () => {},
        coinSpinning: false,
        seat: "A",
        selfName: "测试训练家",
        prompt: { seat: "A", generation: 1, kind: "order", options: ["first", "second"], max: 1 },
      } as unknown as PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };

      const html = renderToStaticMarkup(createElement(PreMatchOrderStage, { model: mockModel }));
      expect(html).toContain('data-decision-mode="symmetric"');
      expect(html).toContain('data-testid="choose-first-btn"');
      expect(html).toContain('data-testid="choose-second-btn"');
      expect(html.match(/data-action-intent="secondary"/g)).toHaveLength(2);
      expect(html).not.toContain('data-action-intent="primary"');
      expect(html).not.toContain("btn-navy");
      expect(html).not.toContain("btn-y");
    });
  }

  test("card-pool guard: every optional effect in content/source/cards projects and presents cleanly without raw English keys or 选项 1", () => {
    const cardsDir = fileURLToPath(new URL("../../../content/source/cards", import.meta.url));
    const files = readdirSync(cardsDir)
      .filter((f) => f.endsWith(".json"))
      .sort();

    type OptionalEntry = {
      file: string;
      name: string;
      hasQuotaGroup: boolean;
      node: Extract<EffectNode, { kind: "optional" }>;
    };
    const entries: OptionalEntry[] = [];

    const collect = (val: unknown, file: string, name: string, hasQuotaGroup: boolean): void => {
      if (!val || typeof val !== "object") return;
      if (Array.isArray(val)) {
        for (const item of val) collect(item, file, name, hasQuotaGroup);
        return;
      }
      const rec = val as Record<string, unknown>;
      if (rec.kind === "optional" && Array.isArray(rec.nodes)) {
        entries.push({
          file,
          name,
          hasQuotaGroup,
          node: rec as unknown as Extract<EffectNode, { kind: "optional" }>,
        });
      }
      for (const child of Object.values(rec)) collect(child, file, name, hasQuotaGroup);
    };

    for (const file of files) {
      const raw = JSON.parse(readFileSync(`${cardsDir}/${file}`, "utf8")) as {
        revisions?: {
          definition: {
            name: string;
            abilities?: { quota?: unknown; activation?: unknown }[];
            attacks?: unknown[];
            effect?: unknown;
          };
        }[];
      };
      for (const rev of raw.revisions ?? []) {
        const def = rev.definition;
        for (const ab of def.abilities ?? []) {
          const hasGroup = Boolean(
            ab.quota && typeof ab.quota === "object" && "group" in (ab.quota as object),
          );
          collect(ab.activation, file, def.name, hasGroup);
        }
        collect(def.attacks, file, def.name, false);
        collect(def.effect, file, def.name, false);
      }
    }

    expect(entries.length).toBeGreaterThanOrEqual(40);

    const controlReasonOf = (
      node: Extract<EffectNode, { kind: "optional" }>,
      hasQuotaGroup: boolean,
    ): string | undefined => {
      if (hasQuotaGroup || node.usageGroup) return "optional_named_ability";
      if (node.nodes.some((x) => x.kind === "inspect_hand" && x.destination === "bench"))
        return "optional_inspect_bench";
      if (node.nodes.some((x) => x.kind === "attach_deck_energy")) return "optional_energy";
      if (
        node.nodes.some(
          (x) =>
            x.kind === "remove_field_card" && x.targets.length === 1 && x.targets[0] === "stadium",
        )
      )
        return "optional_stadium_discard";
      if (node.nodes.some((x) => x.kind === "search_deck")) return "optional_search";
      if (node.nodes.some((x) => x.kind === "return_pokemon" && x.destination === "deck"))
        return "optional_shuffle_source";
      return undefined;
    };

    for (const entry of entries) {
      const persistedReason = controlReasonOf(entry.node, entry.hasQuotaGroup);
      const basePrompt: PlayerPrompt = {
        seat: "A",
        generation: 1,
        kind: "choose_option",
        options: [0, 1],
        max: 1,
        ...(persistedReason ? { reason: persistedReason } : {}),
      };

      // Run through real engine visibility projection (`buildBattleViewEnvelope` -> `project`).
      const cloned: MatchState = structuredClone(state);
      const sourceInstance = cloned.players.A.active!.layers.at(-1)!.cards[0]!;
      cloned.stack.push({
        frameId: `guard-${entry.file}`,
        parentFrameId: null,
        rootActionId: `guard-${entry.file}`,
        controller: "A",
        actor: "A",
        window: "M",
        sourceCards: [sourceInstance],
        nodes: [entry.node],
        stepIndex: 0,
        locals: [],
        costCommitted: true,
        disposedSources: [],
        returnTarget: "M",
      });
      cloned.next = {
        type: "decision",
        group: { generation: 1, opened: 1, prompts: [basePrompt], sealed: {} },
      };

      const projectedEnv = buildBattleViewEnvelope(
        cloned,
        { role: "player", seat: "A" },
        "solo_mirror",
        () => "guard",
      );
      expect(projectedEnv.prompt).not.toBeNull();
      const effectiveReason = projectedEnv.view.promptMeta?.reason ?? projectedEnv.prompt!.reason;
      expect(
        effectiveReason,
        `${entry.file} (${entry.name}) missing projected reason`,
      ).toBeTruthy();

      const pres = resolveDecisionPresentation(
        projectedEnv.prompt!,
        "A",
        projectedEnv,
        pool.catalog,
      );
      expect(pres.title, `${entry.file} title`).toBeTruthy();
      expect(pres.subtitle, `${entry.file} subtitle`).toBeTruthy();
      expect(pres.actions.mode, `${entry.file} mode`).toBe("confirm");

      const texts = [
        pres.title,
        pres.subtitle ?? "",
        pres.actions.mode === "confirm" ? pres.actions.primary.label : "",
        pres.actions.mode === "confirm" ? pres.actions.secondary.label : "",
      ].join(" | ");
      expect(texts, `${entry.file} leaked raw key`).not.toMatch(
        /\b(optional_[a-z_]+|keep|decline|reroll|heads|tails)\b/u,
      );
      expect(texts, `${entry.file} fell back to 选项 1`).not.toContain("选项 1");
      expect(texts, `${entry.file} fell back to 选择结算选项`).not.toContain("选择结算选项");
    }
  });
});
