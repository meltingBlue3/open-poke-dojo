import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Action } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { CardPresentation } from "@open-poke-dojo/ui";
import { BattleFieldCard } from "../src/components/battle/BattleFieldCard";
import { resolveHandUnavailableReason } from "../src/components/battle/BattleHandInspectorView";
import { BattleInspectorPanel } from "../src/components/battle/BattleInspectorPanel";
import type { BattlePlayerView } from "../src/components/battle/logic/models";
import type { BattleCatalog, ProjectedEntityShape } from "../src/utils/battleHud";

const BASE_MON: CardPresentation = {
  printId: "cn:501",
  artPrintId: null,
  name: "拉鲁拉丝",
  category: "pokemon",
  attribute: 5,
  stage: "basic",
  hp: 70,
  retreat: 1,
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "001/050",
  attacksSummary: [{ id: "atk-1", name: "念力", cost: [5], damage: 20, text: "" }],
  abilitiesSummary: [],
  accentHex: "#9456B8",
};

const EVO_MON: CardPresentation = {
  printId: "cn:502",
  artPrintId: null,
  name: "沙奈朵ex",
  category: "pokemon",
  attribute: 5,
  stage: "stage2",
  hp: 310,
  retreat: 2,
  formats: ["standard"],
  ruleTags: ["ex"],
  setCode: "TEST",
  collectorNumber: "002/050",
  attacksSummary: [{ id: "atk-2", name: "奇迹之力", cost: [5, 5, 11], damage: 190, text: "" }],
  abilitiesSummary: [{ id: "ab-1", name: "精神拥抱", text: "从弃牌区附着基本超能量。" }],
  accentHex: "#9456B8",
};

const TOOL_CARD: CardPresentation = {
  printId: "cn:503",
  artPrintId: null,
  name: "勇气的护符",
  category: "trainer",
  subtype: "pokemon_tool",
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "003/050",
  attacksSummary: [],
  abilitiesSummary: [],
  trainerText: "最大HP+50。",
  accentHex: "#7C4DCA",
};

const DOUBLE_ENERGY: CardPresentation = {
  printId: "cn:504",
  artPrintId: null,
  name: "双涡轮能量",
  category: "energy",
  attribute: 11,
  basic: false,
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "004/050",
  attacksSummary: [],
  abilitiesSummary: [],
  accentHex: "#949BA4",
};

const STADIUM_CARD: CardPresentation = {
  printId: "cn:505",
  artPrintId: null,
  name: "妨碍之塔",
  category: "trainer",
  subtype: "stadium",
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "005/050",
  attacksSummary: [],
  abilitiesSummary: [],
  trainerText: "双方道具效果全部失效。",
  accentHex: "#259A6D",
};

const ITEM_CARD: CardPresentation = {
  printId: "cn:506",
  artPrintId: null,
  name: "高级球",
  category: "trainer",
  subtype: "item",
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "006/050",
  attacksSummary: [],
  abilitiesSummary: [],
  trainerText: "丢弃2张手牌检索宝可梦。",
  accentHex: "#2D8AD3",
};

const SUPPORTER_CARD: CardPresentation = {
  printId: "cn:507",
  artPrintId: null,
  name: "博士的研究",
  category: "trainer",
  subtype: "supporter",
  formats: ["standard"],
  ruleTags: [],
  setCode: "TEST",
  collectorNumber: "007/050",
  attacksSummary: [],
  abilitiesSummary: [],
  trainerText: "丢弃手牌并抽7张。",
  accentHex: "#E05A33",
};

const CATALOG: BattleCatalog = {
  [BASE_MON.printId]: BASE_MON,
  [EVO_MON.printId]: EVO_MON,
  [TOOL_CARD.printId]: TOOL_CARD,
  [DOUBLE_ENERGY.printId]: DOUBLE_ENERGY,
  [STADIUM_CARD.printId]: STADIUM_CARD,
  [ITEM_CARD.printId]: ITEM_CARD,
  [SUPPORTER_CARD.printId]: SUPPORTER_CARD,
};

function sampleEntity(overrides: Partial<ProjectedEntityShape> = {}): ProjectedEntityShape {
  return {
    print: EVO_MON.printId,
    hp: 290,
    maxHp: 360,
    retreatCost: 2,
    energyUnits: [[11], [11]],
    attachmentEnergyUnits: [0, 0, 2],
    statuses: [],
    cannotAttack: true,
    cannotRetreat: true,
    weaknessOverride: { attribute: 2, factor: 2 },
    roles: ["pokemon_tool", "pokemon_tool", "energy"],
    forms: [[BASE_MON.printId], [EVO_MON.printId]],
    attachments: [TOOL_CARD.printId, TOOL_CARD.printId, DOUBLE_ENERGY.printId],
    ...overrides,
  };
}

function samplePlayer(overrides: Partial<BattlePlayerView> = {}): BattlePlayerView {
  return {
    active: null,
    bench: [],
    hand: [],
    deckCount: 40,
    discard: [],
    lost: [],
    prizes: 6,
    attached: false,
    retreated: false,
    supporterUsed: false,
    stadiumPlayed: false,
    ...overrides,
  } as unknown as BattlePlayerView;
}

function sampleView(
  overrides: Partial<BattleViewEnvelope["view"]> = {},
): BattleViewEnvelope["view"] {
  return {
    turn: 2,
    firstPlayer: "A",
    stadium: null,
    ...overrides,
  } as unknown as BattleViewEnvelope["view"];
}

describe("BattleFieldCard modular rendering", () => {
  it("renders tool peek (suppressed lock + multi-tool qty), continuous status rail, damage float, and tag", () => {
    const html = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "self",
        slot: 0,
        entity: sampleEntity(),
        card: EVO_MON,
        catalog: CATALOG,
        width: 112,
        isMobile: false,
        toolsSuppressed: true,
        abilityReady: true,
        damageFloat: { key: "fx-1", text: "-40" },
        tag: { label: "进化目标", tone: "gold" },
        onClick: vi.fn(),
      }),
    );

    expect(html).toContain("opd-hit-shake");
    expect(html).toContain('data-testid="tool-peek-self-0"');
    expect(html).toContain('data-testid="tool-peek-lock-self-0"');
    expect(html).toContain('data-testid="tool-peek-qty-self-0">×2<');
    expect(html).toContain('data-testid="damage-float-self-0">-40<');
    expect(html).toContain('data-testid="field-tag-self-0">进化目标<');
    expect(html).not.toContain('data-testid="ability-ready-badge-0"');
    expect(html).toContain('data-testid="status-cannot-attack"');
    expect(html).toContain('data-testid="status-cannot-retreat"');
    expect(html).toContain('data-testid="status-weakness-override"');
    expect(html).toContain("弱×2");
  });

  it("renders desktop and touch allocation overlays with KO preview and suppresses tool peek during allocation", () => {
    const desktopHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "opp",
        slot: 1,
        entity: sampleEntity({ hp: 40, maxHp: 70 }),
        card: BASE_MON,
        catalog: CATALOG,
        width: 96,
        isMobile: false,
        toolsSuppressed: false,
        allocation: {
          count: 4,
          canInc: false,
          canDec: true,
          onInc: vi.fn(),
          onDec: vi.fn(),
        },
        onClick: vi.fn(),
      }),
    );
    expect(desktopHtml).not.toContain("tool-peek-opp-1");
    expect(desktopHtml).toContain('data-testid="alloc-slot-1"');
    expect(desktopHtml).toContain('data-testid="alloc-ko-badge-1">即将昏厥<');
    expect(desktopHtml).toContain('data-testid="alloc-count-1">4<');
    expect(desktopHtml).toContain('data-testid="alloc-inc-1"');

    const touchHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "opp",
        slot: 2,
        entity: sampleEntity({ hp: 70, maxHp: 70 }),
        card: BASE_MON,
        catalog: CATALOG,
        width: 68,
        isMobile: true,
        isTouchInput: true,
        toolsSuppressed: false,
        allocation: {
          count: 2,
          canInc: true,
          canDec: true,
          onInc: vi.fn(),
          onDec: vi.fn(),
        },
        onClick: vi.fn(),
      }),
    );
    expect(touchHtml).toContain("alloc-card-overlay mobile");
    expect(touchHtml).toContain('data-testid="alloc-count-2">2 个<');
    expect(touchHtml).toContain('data-testid="alloc-dec-2"');
  });
});

describe("BattleInspectorPanel modular rendering", () => {
  it("renders field inspector with HP bonus, continuous chips, suppressed tools, energy units, and evolution chain", () => {
    const active = sampleEntity();
    const html = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: false,
        seat: "A",
        view: sampleView({
          stadium: { print: STADIUM_CARD.printId, toolsSuppressed: true } as never,
        }),
        selfPlayer: samplePlayer({ active: active as never }),
        oppPlayer: samplePlayer(),
        catalog: CATALOG,
        legalActions: [],
        isMyTurn: true,
        selected: { kind: "field", owner: "self", slot: 0, printId: EVO_MON.printId },
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: vi.fn(),
        onOpenCostTray: vi.fn(),
        onZoomCard: vi.fn(),
      }),
    );

    expect(html).toContain('data-testid="field-inspector"');
    expect(html).toContain("HP 290/360 (+50)");
    expect(html).toContain("撤退 2");
    expect(html).toContain("下回合无法攻击");
    expect(html).toContain("无法撤退");
    expect(html).toContain("弱点改写 ×2");
    expect(html).toContain("已被竞技场失效");
    expect(html).toContain('data-testid="inspector-energy-units-cn:504">2能<');
    expect(html).toContain("进化层（2 层）");
    expect(html).toContain('data-testid="inspector-form-cn:501"');
    expect(html).toContain('data-testid="inspector-form-cn:502"');
  });

  it("renders stadium suppression notice and hand inspector CTAs / board hints", () => {
    const stadiumHtml = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: false,
        seat: "A",
        view: sampleView({
          stadium: { print: STADIUM_CARD.printId, toolsSuppressed: true } as never,
        }),
        selfPlayer: samplePlayer(),
        oppPlayer: samplePlayer(),
        catalog: CATALOG,
        legalActions: [],
        isMyTurn: true,
        selected: { kind: "stadium", printId: STADIUM_CARD.printId },
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: vi.fn(),
        onOpenCostTray: vi.fn(),
        onZoomCard: vi.fn(),
      }),
    );
    expect(stadiumHtml).toContain("双方场上宝可梦道具效果失效");

    const costTrainer: Extract<Action, { kind: "trainer" }> = {
      kind: "trainer",
      cards: ["h-1", "h-2", "h-3"],
    };
    const handHtml = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: false,
        seat: "A",
        view: sampleView(),
        selfPlayer: samplePlayer(),
        oppPlayer: samplePlayer(),
        catalog: CATALOG,
        legalActions: [costTrainer],
        isMyTurn: true,
        selected: { kind: "hand", ref: "h-1", printId: ITEM_CARD.printId },
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: true,
        multiCardTrainerActions: [costTrainer],
        onFireAction: vi.fn(),
        onOpenCostTray: vi.fn(),
        onZoomCard: vi.fn(),
      }),
    );
    expect(handHtml).toContain('data-testid="hand-inspector"');
    expect(handHtml).toContain('data-testid="action-open-cost-tray-btn"');
    expect(handHtml).toContain('data-testid="board-direct-hint"');
    expect(handHtml).toContain("跳级进化");
  });

  it("computes every hand unavailable reason accurately", () => {
    const baseView = sampleView({ turn: 1, firstPlayer: "A" });
    expect(
      resolveHandUnavailableReason({
        isMyTurn: false,
        card: BASE_MON,
        selfPlayer: samplePlayer(),
        seat: "A",
        view: baseView,
      }),
    ).toBe("当前不是你的行动回合");

    expect(
      resolveHandUnavailableReason({
        isMyTurn: true,
        card: DOUBLE_ENERGY,
        selfPlayer: samplePlayer({ attached: true }),
        seat: "A",
        view: baseView,
      }),
    ).toBe("本回合已使用过手牌附能额度");

    expect(
      resolveHandUnavailableReason({
        isMyTurn: true,
        card: ITEM_CARD,
        selfPlayer: samplePlayer({ locks: { items: true, tools: false } } as never),
        seat: "A",
        view: baseView,
      }),
    ).toBe("受对手效果限制，本回合无法使用物品");

    expect(
      resolveHandUnavailableReason({
        isMyTurn: true,
        card: TOOL_CARD,
        selfPlayer: samplePlayer({ locks: { items: false, tools: true } } as never),
        seat: "A",
        view: baseView,
      }),
    ).toBe("受对手特性限制，当前无法装备道具");

    expect(
      resolveHandUnavailableReason({
        isMyTurn: true,
        card: SUPPORTER_CARD,
        selfPlayer: samplePlayer({ supporterUsed: false }),
        seat: "A",
        view: baseView,
      }),
    ).toBe("先攻首回合不能使用支援者");

    expect(
      resolveHandUnavailableReason({
        isMyTurn: true,
        card: SUPPORTER_CARD,
        selfPlayer: samplePlayer({ supporterUsed: true }),
        seat: "A",
        view: sampleView({ turn: 3, firstPlayer: "A" }),
      }),
    ).toBe("本回合已使用过支援者");

    expect(
      resolveHandUnavailableReason({
        isMyTurn: true,
        card: STADIUM_CARD,
        selfPlayer: samplePlayer({ stadiumPlayed: true }),
        seat: "A",
        view: sampleView(),
      }),
    ).toBe("本回合已打出过竞技场");

    expect(
      resolveHandUnavailableReason({
        isMyTurn: true,
        card: EVO_MON,
        selfPlayer: samplePlayer(),
        seat: "A",
        view: sampleView(),
      }),
    ).toBe("当前场上没有可进化的目标或刚入场回合无法进化");
  });
});
