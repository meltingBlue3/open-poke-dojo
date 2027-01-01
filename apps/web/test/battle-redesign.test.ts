import "./catalog-fixture";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import {
  advanceMatch,
  type Action,
  type EnergyAttributeCode,
  type MatchState,
  type PlayerPrompt,
} from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { CardFace, CardZoomModal } from "@open-poke-dojo/ui";
import { command, example, opening } from "../../../packages/test-utils/src/index.js";
import { BattlePromptModals } from "../src/components/BattlePromptModals";
import { getBoardTargets } from "../src/hooks/battle/interactionDerivations";
import { genericOptionLabel, promptSubtitle } from "../src/components/battle/prompts/promptShared";
import {
  classifyTouchHandGesture,
  isDragDropReady,
  shouldPromoteHandScrollToDrag,
} from "../src/hooks/useBattleGesture";
import { resolveBattleViewportMode } from "../src/hooks/useViewport";
import { BattleBoardOverlays } from "../src/components/battle/BattleBoardOverlays";
import {
  BattleCenterSeam,
  BattleCollapsedChrome,
  BattleRightSidebar,
} from "../src/components/battle/BattleBoardZones";
import { BattleFieldCard } from "../src/components/battle/BattleFieldCard";
import {
  BattleInspectorPanel,
  BattleLogSection,
} from "../src/components/battle/BattleInspectorPanel";
import {
  BattleTimerPill,
  PlayerLockBadge,
  resolvePlayerAvatarAttribute,
  SoloMirrorBar,
  TurnQuotaStrip,
} from "../src/components/battle/BattleTurnHud";
import {
  analyzeRetreatState,
  buildAllocateTargetMap,
  buildEntityZoomCollection,
  canPeekBoard,
  canSatisfyEnergyCost,
  countScriptChoices,
  describeBoardPromptTitle,
  actionSourceSlots,
  getAbilityReadySlots,
  getAttackDisabledReason,
  getPlayableHandRefs,
  getTurnQuotaItems,
  getValidFieldTargetsForHand,
  isBoardDirectPrompt,
  shouldExitCardActionMode,
  slotHasContextActions,
} from "../src/components/battle/battleTypes";
import { extractIncrementalBattleFx } from "../src/hooks/useBattleEventFx";
import {
  formatMatchSeatLabel,
  formatReplayTimelineHighlights,
  sanitizePersistedSlice,
  useDojoStore,
  type MatchHistoryRecord,
} from "../src/services/dojoStore";
import { PracticeStats } from "../src/components/PracticeStats";
import { resolveResultPresentation } from "../src/screens/ResultScreen";
import { buildHudFromProjectedEntity } from "../src/utils/battleHud";
import { describeProjectedEvent, describeProjectedEventSegments } from "../src/utils/events";

const pool = readPackage(
  readFileSync(new URL("../../../content/packages/cn-standard-7.2-c.json", import.meta.url)),
  (bytes) => createHash("sha256").update(bytes).digest("hex"),
).profiles.standard!;

test("full fallback card faces show Special Energy text and every attack cost symbol", () => {
  const energy = Object.values(pool.catalog).find((c) => c.category === "energy")!;
  const words = "附着后提供1个火能量，火属性宿主的最大HP增加20点。";
  const energyHtml = renderToStaticMarkup(
    createElement(CardFace, {
      card: { ...energy, basic: false, energyText: words },
      density: "full",
      artBaseUrl: "",
      width: 280,
    }),
  );
  expect(energyHtml).toContain(words);
  const pokemon = Object.values(pool.catalog).find((c) => c.category === "pokemon")!;
  const pokemonHtml = renderToStaticMarkup(
    createElement(CardFace, {
      card: {
        ...pokemon,
        attribute: 1,
        abilitiesSummary: [],
        attacksSummary: [
          { id: "five", name: "五个火能量", cost: [2, 2, 2, 2, 2], damage: 120, text: "" },
        ],
      },
      density: "full",
      artBaseUrl: "",
      width: 280,
    }),
  );
  expect(pokemonHtml.match(/aria-label="火能量"/g)).toHaveLength(5);
});

vi.mock("../src/services/battleSession", () => ({
  useBattleSession: () => ({ catalog: pool.catalog, setZoomCard: () => {} }),
}));

function buildState(deckA: string[], deckB: string[]): MatchState {
  const pad = (cards: string[]) => [
    ...cards,
    ...Array<string>(Math.max(0, 60 - cards.length)).fill("cn:21850"),
  ];
  return opening({
    ...example(),
    content: pool.content,
    decks: { A: pad(deckA), B: pad(deckB) },
  });
}

function envFor(state: MatchState, seat: "A" | "B" = "A") {
  return buildBattleViewEnvelope(state, { role: "player", seat }, "solo_mirror", () => "tok");
}

test.each([
  ["optional_draw", "抽牌"],
  ["return_attachment", "收回能量"],
] as const)("the two choices for %s describe outcomes by value", (reason, label) => {
  const p: PlayerPrompt = {
    kind: "choose_option",
    reason,
    seat: "A",
    generation: 1,
    max: 1,
    options: [0, 1],
  };
  expect(promptSubtitle(p, reason, 0)).toContain(label);
  expect(genericOptionLabel(p, 1, 0, reason, undefined)).toBe(label);
  expect(genericOptionLabel(p, 0, 1, reason, undefined)).toBe("不" + label);
});

test.each(["A", "B"] as const)(
  "bench selection for %s distinguishes owners of the same slot",
  (seat) => {
    const env = envFor(buildState(["cn:12875"], ["cn:17534"]), seat);
    const ref = "bench-" + seat + "-8-0";
    const prompt: PlayerPrompt = {
      kind: "select_cards",
      seat,
      generation: 8,
      zone: "bench",
      options: [ref],
      max: 1,
      exact: 1,
    };
    const rival: PlayerPrompt = {
      ...prompt,
      targetSeat: seat === "A" ? "B" : "A",
      filterDesc: "keep_bench",
    };
    const targets = (activeBoardPrompt: PlayerPrompt) =>
      getBoardTargets({ env, seat, catalog: pool.catalog }, { activeBoardPrompt }).benchRefs;
    expect([...targets(rival)]).toEqual([["opp:1", ref]]);
    expect([...targets(prompt)]).toEqual([["self:1", ref]]);
    expect(describeBoardPromptTitle(rival, env, pool.catalog)).toContain("对手");
  },
);

function stepAction(state: MatchState, seat: "A" | "B", action: Action): MatchState {
  const res = advanceMatch(state, command(state, seat, action));
  if (res.status !== "candidate") throw Error(`action rejected: ${res.status}`);
  return res.state;
}

describe("Card-First Battle UI Redesign (P0–P2)", () => {
  test("P0-1: Two-step card-first retreat handles free retreat, multi-unit Neo Upper Energy, and prevents overshooting", () => {
    const retreatActions: Extract<Action, { kind: "retreat" }>[] = [
      { kind: "retreat", bench: 0, discard: [0] }, // Neo Upper Energy (2 units)
      { kind: "retreat", bench: 1, discard: [0] },
      { kind: "retreat", bench: 0, discard: [1, 2] }, // 2x Basic Psychic (1 + 1 units)
      { kind: "retreat", bench: 1, discard: [1, 2] },
    ];
    const activeEntity = {
      print: "cn:12713", // 沙奈朵ex (retreat 2)
      hp: 310,
      maxHp: 310,
      retreatCost: 2,
      energyUnits: [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [5], [5]],
      attachmentEnergyUnits: [2, 1, 1, 0],
      statuses: [],
      roles: ["special_energy", "basic_energy", "basic_energy", "pokemon_tool"],
      forms: [["cn:13951"], ["cn:12791"], ["cn:12713"]],
      attachments: ["cn:20668", "cn:21850", "cn:21850", "cn:21090"],
    };

    // Initial: nothing selected -> 3 energy cards shown (tool excluded), bench not yet clickable
    const s0 = analyzeRetreatState(retreatActions, activeEntity, []);
    expect(s0.isFree).toBe(false);
    expect(s0.requiredCost).toBe(2);
    expect(s0.energyOptions).toHaveLength(3);
    expect(s0.energyOptions[0]!.units).toBe(2);
    expect(s0.matchedDiscard).toBeNull();
    expect(s0.legalBenchSlots.size).toBe(0);

    // Selecting Neo Upper Energy (attIdx 0, 2 units) satisfies cost immediately and disables basic energies
    const sNeo = analyzeRetreatState(retreatActions, activeEntity, [0]);
    expect(sNeo.selectedUnits).toBe(2);
    expect(sNeo.matchedDiscard).toEqual([0]);
    expect(Array.from(sNeo.legalBenchSlots)).toEqual([1, 2]);
    expect(sNeo.energyOptions[1]!.canToggle).toBe(false);
    expect(sNeo.findActionForBenchSlot(2)).toEqual({ kind: "retreat", bench: 1, discard: [0] });

    // Selecting 1 basic psychic (attIdx 1) -> 1/2, Neo Upper disabled (would overshoot), 2nd basic enabled
    const sOne = analyzeRetreatState(retreatActions, activeEntity, [1]);
    expect(sOne.selectedUnits).toBe(1);
    expect(sOne.matchedDiscard).toBeNull();
    expect(sOne.energyOptions[0]!.canToggle).toBe(false);
    expect(sOne.energyOptions[2]!.canToggle).toBe(true);

    // Selecting 2nd basic psychic (attIdx 1, 2) -> satisfies 2/2 and lights up bench
    const sTwo = analyzeRetreatState(retreatActions, activeEntity, [1, 2]);
    expect(sTwo.selectedUnits).toBe(2);
    expect(sTwo.matchedDiscard).toEqual([1, 2]);
    expect(Array.from(sTwo.legalBenchSlots)).toEqual([1, 2]);

    // Free retreat skips energy step immediately
    const sFree = analyzeRetreatState(
      [{ kind: "retreat", bench: 0, discard: [] }],
      { ...activeEntity, retreatCost: 0 },
      [],
    );
    expect(sFree.isFree).toBe(true);
    expect(Array.from(sFree.legalBenchSlots)).toEqual([1]);
  });

  test("P0-2: Gardevoir ex Embrace attaches trigger badge to Gardevoir ex (never Drifloon) and counts discard basic Psychic", () => {
    const state = buildState(["cn:12875", "cn:13951"], ["cn:17534"]);
    const env = envFor(state, "A");
    const mockSelfPlayer = {
      ...env.view.players.A,
      active: {
        print: "cn:12875", // 飘飘球 (target, NOT source)
        hp: 70,
        maxHp: 70,
        retreatCost: 1,
        energyUnits: [],
        attachmentEnergyUnits: [],
        statuses: [],
        conditions: { poison: null, burn: null, exclusive: null },
        cannotAttack: false,
        cannotRetreat: false,
        weaknessRemoved: false,
        weaknessOverride: null,
        roles: [],
        forms: [["cn:12875"]],
        attachments: [],
      },
      bench: [
        {
          print: "cn:12713", // 沙奈朵ex (source!)
          hp: 310,
          maxHp: 310,
          retreatCost: 2,
          energyUnits: [],
          attachmentEnergyUnits: [],
          statuses: [],
          conditions: { poison: null, burn: null, exclusive: null },
          cannotAttack: false,
          cannotRetreat: false,
          weaknessRemoved: false,
          weaknessOverride: null,
          roles: [],
          forms: [["cn:13951"], ["cn:12713"]],
          attachments: [],
        },
      ],
      discard: ["cn:21850", "cn:16129", "cn:21851", "cn:21958"], // 2 basic psychic + 1 dark + 1 luminous
    };
    const embraceLegal: Extract<Action, { kind: "card_action" }>[] = [
      { kind: "card_action", sourceRef: "board-A-4-1", scriptId: "ability-test", targets: [0, 0] },
      { kind: "card_action", sourceRef: "board-A-4-1", scriptId: "ability-test", targets: [0, 1] },
      { kind: "card_action", sourceRef: "board-A-4-1", scriptId: "ability-test", targets: [1, 0] },
      { kind: "card_action", sourceRef: "board-A-4-1", scriptId: "ability-test", targets: [1, 1] },
    ];

    expect(slotHasContextActions(1, false, mockSelfPlayer, embraceLegal)).toBe(true);
    expect(actionSourceSlots(embraceLegal)).toEqual([1]);
    expect(countScriptChoices(embraceLegal)).toBe(2);
    const ready = getAbilityReadySlots(embraceLegal);
    expect(ready.has(1)).toBe(true); // 沙奈朵ex glows!
    expect(ready.has(0)).toBe(false); // 飘飘球 does NOT get ability trigger!
  });

  test("P0-3: Rare Candy is marked playable from evolve.candy and inspector omits sidebar target text buttons", () => {
    const actions: Action[] = [
      { kind: "evolve", card: "A-0-2", target: 1, candy: "A-0-0" },
      { kind: "evolve", card: "A-0-2", target: 1, candy: "A-0-1" },
      { kind: "attach", card: "A-0-3", target: 0 },
      { kind: "attach", card: "A-0-3", target: 1 },
    ];
    const playable = getPlayableHandRefs(actions);
    expect(playable.has("A-0-0")).toBe(true);
    expect(playable.has("A-0-1")).toBe(true);
    expect(playable.has("A-0-2")).toBe(true);
    expect(playable.has("A-0-3")).toBe(true);

    // Stage 2 card collapses duplicate Rare Candy copies per Basic target
    const stage2Targets = getValidFieldTargetsForHand("A-0-2", actions);
    expect(stage2Targets.get(1)).toHaveLength(1);
    expect(stage2Targets.get(1)![0]).toEqual({
      kind: "evolve",
      card: "A-0-2",
      target: 1,
      candy: "A-0-0",
    });

    // Inspector renders board-direct guidance instead of sidebar "备战位 1 / 2" buttons
    const state = buildState(["cn:17534", "cn:21850"], ["cn:17534"]);
    const env = envFor(state, "A");
    const handEnergy = env.view.players.A.hand!.find((h) => h.print === "cn:21850")!;
    const html = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: false,
        seat: "A",
        view: env.view,
        selfPlayer: env.view.players.A,
        oppPlayer: env.view.players.B,
        catalog: pool.catalog,
        legalActions: env.legalActions,
        isMyTurn: true,
        selected: { kind: "hand", ref: handEnergy.ref, printId: handEnergy.print },
        hoverPrint: null,
        validFieldTargets: getValidFieldTargetsForHand(handEnergy.ref, env.legalActions),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: () => {},
        onOpenCostTray: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(html).toContain("board-direct-hint");
    expect(html).not.toContain("action-target-attach-0");
    expect(html).not.toContain("暂不可打出");
  });

  test("P0-4/5/6/7: select_target, allocate_counters, promote, evolve_bench, and counter_count are board-direct (zero scrim)", () => {
    const state = buildState(["cn:17534"], ["cn:17534"]);
    const env = envFor(state, "A");
    const boardPrompts: {
      prompt: PlayerPrompt;
      meta?: {
        sourcePrint?: string;
        targetSeat?: "A" | "B";
        reason?: string;
        transferFrom?: number;
        transferTo?: number;
      };
    }[] = [
      {
        prompt: {
          seat: "A",
          generation: 1,
          kind: "select_target",
          targetSeat: "B",
          options: ["A-1-1"],
          max: 1,
        },
        meta: { sourcePrint: "cn:9432", targetSeat: "B", reason: "switch_opponent" },
      },
      {
        prompt: {
          seat: "A",
          generation: 2,
          kind: "allocate_counters",
          total: 6,
          options: ["A-2-1"],
          max: 6,
        },
        meta: { sourcePrint: "cn:17606" },
      },
      {
        prompt: {
          seat: "A",
          generation: 3,
          kind: "promote",
          options: [0],
          max: 1,
        },
      },
      {
        prompt: {
          seat: "A",
          generation: 4,
          kind: "select_cards",
          zone: "bench",
          filterDesc: "evolve_bench",
          options: ["bench-A-4-0-0"],
          max: 2,
        },
      },
      {
        prompt: {
          seat: "A",
          generation: 5,
          kind: "choose_option",
          reason: "counter_count",
          options: [1, 2, 3],
          max: 1,
        },
        meta: { transferFrom: 0, transferTo: 1 },
      },
    ];

    for (const { prompt: p, meta } of boardPrompts) {
      expect(isBoardDirectPrompt(p)).toBe(true);
      const rendered = renderToStaticMarkup(
        createElement(BattlePromptModals, {
          seat: "A",
          envelope: { ...env, prompt: p, view: { ...env.view, promptMeta: meta ?? null } },
          cardBackId: "classic-blue",
          isMobile: false,
          boardDirectHandled: true,
          onSubmitDecision: () => {},
        }),
      );
      expect(rendered).toBe("");
    }

    expect(
      describeBoardPromptTitle(
        boardPrompts[0]!.prompt,
        { ...env, view: { ...env.view, promptMeta: boardPrompts[0]!.meta ?? null } },
        pool.catalog,
      ),
    ).toContain("老大的指令");
    expect(
      describeBoardPromptTitle(
        boardPrompts[1]!.prompt,
        { ...env, view: { ...env.view, promptMeta: boardPrompts[1]!.meta ?? null } },
        pool.catalog,
      ),
    ).toContain("多龙巴鲁托ex");

    // In-place allocation card shows +/- controls and live KO preview
    const oppMon = env.view.players.B.active!;
    if ("faceDown" in oppMon) throw Error("unexpected faceDown");
    const cardHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "opp",
        slot: 1,
        entity: oppMon,
        card: pool.catalog[oppMon.print]!,
        catalog: pool.catalog,
        width: 88,
        isMobile: false,
        toolsSuppressed: false,
        validTarget: true,
        allocation: {
          count: 7,
          canInc: false,
          canDec: true,
          onInc: () => {},
          onDec: () => {},
        },
        onClick: () => {},
      }),
    );
    expect(cardHtml).toContain("alloc-dec-1");
    expect(cardHtml).toContain("alloc-inc-1");
    expect(cardHtml).toContain("即将昏厥");
  });

  test("P0-8 & P2-11: copy_attack shows opponent CardFace + cost/damage/text; look_top renders compact strip without search input", () => {
    const state = buildState(["cn:20703"], ["cn:17534"]); // 梦幻ex vs 多龙梅西亚
    const baseEnv = envFor(state, "A");
    const oppBase = baseEnv.view.players.B.active!;
    if ("faceDown" in oppBase) throw Error("expected live entity");
    const env = {
      ...baseEnv,
      view: {
        ...baseEnv.view,
        players: {
          ...baseEnv.view.players,
          B: {
            ...baseEnv.view.players.B,
            active: { ...oppBase, print: "cn:17606", hp: 320, maxHp: 320 }, // 多龙巴鲁托ex
          },
        },
      },
    };

    const copyPrompt: PlayerPrompt = {
      seat: "A",
      generation: 1,
      kind: "resolve",
      reason: "copy_attack",
      options: ["D1794", "E0631"],
      max: 1,
    };
    const copyHtml = renderToStaticMarkup(
      createElement(BattlePromptModals, {
        seat: "A",
        envelope: { ...env, prompt: copyPrompt },
        cardBackId: "classic-blue",
        isMobile: false,
        boardDirectHandled: true,
        onSubmitDecision: () => {},
      }),
    );
    expect(copyHtml).toContain("copy-attack-modal");
    expect(copyHtml).toContain("多龙巴鲁托ex");
    expect(copyHtml).toContain("幻影潜袭");
    expect(copyHtml).toContain("200");
    expect(copyHtml).toContain("将6个伤害指示物");
    expect(copyHtml).toContain("免费借用");

    for (const isMobile of [false, true]) {
      const ownBenchHtml = renderToStaticMarkup(
        createElement(BattlePromptModals, {
          seat: "A",
          envelope: {
            ...env,
            prompt: {
              ...copyPrompt,
              reason: "copy_bench_attack",
              options: ["0:D1794", "0:E0631"],
            },
            view: {
              ...env.view,
              players: {
                ...env.view.players,
                A: {
                  ...env.view.players.A,
                  bench: [{ ...oppBase, print: "cn:17606", hp: 320, maxHp: 320 }],
                },
              },
            },
          },
          cardBackId: "classic-blue",
          isMobile,
          boardDirectHandled: true,
          onSubmitDecision: () => {},
        }),
      );
      expect(ownBenchHtml).toContain("选择己方备战宝可梦的招式");
      expect(ownBenchHtml).toContain("多龙巴鲁托ex");
      expect(ownBenchHtml).toContain("幻影潜袭");
      expect(ownBenchHtml).toContain("将6个伤害指示物");
      expect(ownBenchHtml).not.toContain("0:E0631");
      expect(ownBenchHtml).not.toContain("免费借用对手战斗宝可梦");
    }

    const lookTopPrompt: PlayerPrompt = {
      seat: "A",
      generation: 2,
      kind: "select_cards",
      zone: "deck",
      filterDesc: "look_top",
      candidates: [
        { searchRef: "deck-A-2-0-0", print: "cn:21846" },
        { searchRef: "deck-A-2-0-1", print: "cn:9432" },
      ],
      options: ["deck-A-2-0-0", "deck-A-2-0-1"],
      min: 1,
      max: 1,
      exact: 1,
    };
    const lookTopHtml = renderToStaticMarkup(
      createElement(BattlePromptModals, {
        seat: "A",
        envelope: {
          ...env,
          prompt: lookTopPrompt,
          view: { ...env.view, promptMeta: { sourcePrint: "cn:17535" } },
        },
        cardBackId: "classic-blue",
        isMobile: false,
        boardDirectHandled: true,
        onSubmitDecision: () => {},
      }),
    );
    expect(lookTopHtml).toContain("look-top-strip");
    expect(lookTopHtml).toContain("多龙奇");
    expect(lookTopHtml).toContain("放回牌库底");
    expect(lookTopHtml).not.toContain("<input");
    expect(lookTopHtml).not.toContain("搜索卡名");
  });

  test("P1-10: Public projection surfaces continuous locks/weakness/restrictions and inspector renders attached card thumbnails", () => {
    // 莉莉艾的皮皮ex (20189) makes opponent Dragon (多龙梅西亚 17534) weak to Psychic x2
    const state = buildState(["cn:17534"], ["cn:20189"]);
    const env = envFor(state, "A");
    const dragonActive = env.view.players.A.active!;
    if ("faceDown" in dragonActive) throw Error("expected live entity");
    expect(dragonActive.weaknessOverride).toEqual({ attribute: 5, factor: 2 });

    // Field card renders SVG weakness override, cannotAttack, cannotRetreat, and ability badge
    const fieldHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "self",
        slot: 0,
        entity: {
          ...dragonActive,
          cannotAttack: true,
          cannotRetreat: true,
          attachments: ["cn:21090", "cn:21958", "cn:20668"],
          roles: ["pokemon_tool", "special_energy", "special_energy"],
          attachmentEnergyUnits: [0, 1, 2],
          forms: [["cn:17534"], ["cn:17535"], ["cn:17606"]],
        },
        card: pool.catalog["cn:17606"]!,
        catalog: pool.catalog,
        width: 110,
        isMobile: false,
        toolsSuppressed: false,
        abilityReady: true,
        onClick: () => {},
      }),
    );
    expect(fieldHtml).toContain("status-cannot-attack");
    expect(fieldHtml).toContain("status-cannot-retreat");
    expect(fieldHtml).toContain("status-weakness-override");
    expect(fieldHtml).toContain("ability-ready-badge-0");

    // Inspector shows real attached tool, special energies, and evolution stack thumbnails
    const inspHtml = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: false,
        seat: "A",
        view: env.view,
        selfPlayer: {
          ...env.view.players.A,
          active: {
            ...dragonActive,
            print: "cn:17606",
            attachments: ["cn:21090", "cn:21958", "cn:20668"],
            roles: ["pokemon_tool", "special_energy", "special_energy"],
            attachmentEnergyUnits: [0, 1, 2],
            forms: [["cn:17534"], ["cn:17535"], ["cn:17606"]],
          },
        },
        oppPlayer: env.view.players.B,
        catalog: pool.catalog,
        legalActions: [],
        isMyTurn: true,
        selected: { kind: "field", owner: "self", slot: 0, printId: "cn:17606" },
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: () => {},
        onOpenCostTray: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(inspHtml).toContain("inspector-tool-cn:21090"); // 勇气护符
    expect(inspHtml).toContain("inspector-energy-cn:21958"); // 夜光能量
    expect(inspHtml).toContain("inspector-energy-cn:20668"); // 新冲天能量
    expect(inspHtml).toContain("inspector-form-cn:17534"); // 多龙梅西亚
    expect(inspHtml).toContain("inspector-form-cn:17535"); // 多龙奇

    // Jellicent ex (22831) item + tool lock projected on opponent player
    const lockHtml = renderToStaticMarkup(
      createElement(PlayerLockBadge, { locks: { items: true, tools: true }, side: "self" }),
    );
    expect(lockHtml).toContain("lock-badge-tools-self");
    expect(lockHtml).toContain("封物品+道具");
  });

  test("P2-12: Turn quota strip accurately distinguishes unused vs used quotas and SoloMirrorBar renders seat switcher + auto-switch", () => {
    const s0 = buildState(["cn:17534", "cn:21850"], ["cn:17534"]);
    const e0 = envFor(s0, "A");
    const qBefore = getTurnQuotaItems(e0.view.players.A, e0.view, "A", true, false);
    expect(qBefore.map((x) => x.id)).toEqual(["attach", "supporter", "retreat"]);
    expect(qBefore.find((x) => x.id === "attach")?.status).toBe("available");
    expect(qBefore.find((x) => x.id === "supporter")?.status).toBe("blocked"); // Turn 1 first player
    expect(qBefore.find((x) => x.id === "retreat")?.status).toBe("available");

    // Attach 1 energy from hand -> attach quota becomes "used"
    const attachAct = e0.legalActions.find((a) => a.kind === "attach")!;
    const s1 = stepAction(s0, "A", attachAct);
    const e1 = envFor(s1, "A");
    const qAfter = getTurnQuotaItems(e1.view.players.A, e1.view, "A", true, false);
    expect(qAfter.find((x) => x.id === "attach")?.status).toBe("used");

    const stripHtml = renderToStaticMarkup(
      createElement(TurnQuotaStrip, {
        selfPlayer: e1.view.players.A,
        view: e1.view,
        seat: "A",
        isMyTurn: true,
        isMobile: false,
      }),
    );
    expect(stripHtml).toContain('data-testid="quota-attach"');
    expect(stripHtml).toContain('data-quota-status="used"');

    const soloHtml = renderToStaticMarkup(
      createElement(SoloMirrorBar, {
        seat: "A",
        seatAName: "多龙",
        seatBName: "沙奈朵",
        otherSeatPending: true,
        commandPending: false,
        autoSwitch: false,
        isMobile: false,
        onSelectSeat: () => {},
        onToggleAutoSwitch: () => {},
      }),
    );
    expect(soloHtml).toContain("solo-mirror-bar");
    expect(soloHtml).toContain("battle-seat-switch-btn");
    expect(soloHtml).toContain("solo-auto-switch-toggle");
    expect(soloHtml).toContain("solo-pending-dot");
  });

  test("D1-1: embrace mode survives commandPending true -> false roundtrip and exits only when idle with 0 actions or prompt", () => {
    const embraceMode = { kind: "card_action" as const, scriptId: "ability-test", sourceSlot: 1 };
    // During commandPending=true, legalActions temporarily drops to [] -> must NOT exit embrace mode
    expect(shouldExitCardActionMode(embraceMode, true, 0, false)).toBe(false);
    expect(shouldExitCardActionMode(embraceMode, true, 0, true)).toBe(false);
    // After commandPending returns false with remaining embrace actions -> stay in embrace mode
    expect(shouldExitCardActionMode(embraceMode, false, 2, false)).toBe(false);
    // Once commandPending is false and no embrace actions remain (or a prompt opened) -> exit cleanly
    expect(shouldExitCardActionMode(embraceMode, false, 0, false)).toBe(true);
    expect(shouldExitCardActionMode(embraceMode, false, 2, true)).toBe(true);
    expect(shouldExitCardActionMode({ kind: "idle" }, false, 0, false)).toBe(false);
  });

  test("D1-2 & D1-3: opponent Active (slot 0) allocation maps via owner:slot and Mobile renders tap-card pill + independent minus button", () => {
    const state = buildState(["cn:17534"], ["cn:17534"]);
    const env = envFor(state, "A");
    const allocPrompt: PlayerPrompt = {
      seat: "A",
      generation: 7,
      kind: "allocate_counters",
      total: 4,
      options: ["B:active:0", "A:active:0"],
      max: 4,
    };
    const targetMap = buildAllocateTargetMap(allocPrompt, pool.catalog, "A", env);
    expect(targetMap.get("opp:0")).toBe(0);
    expect(targetMap.get("self:0")).toBe(1);

    const oppActive = env.view.players.B.active!;
    if ("faceDown" in oppActive) throw Error("expected live entity");

    let submitted: number[] | null = null;
    const allocations = [2, 2];
    const webSlot0Html = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "opp",
        slot: 0,
        entity: oppActive,
        card: pool.catalog[oppActive.print]!,
        catalog: pool.catalog,
        width: 110,
        isMobile: false,
        toolsSuppressed: false,
        validTarget: true,
        allocation: {
          count: allocations[0]!,
          canInc: false,
          canDec: true,
          onInc: () => {},
          onDec: () => {},
        },
        onClick: () => {},
      }),
    );
    expect(webSlot0Html).toContain("alloc-dec-0");
    expect(webSlot0Html).toContain("alloc-inc-0");
    expect(webSlot0Html).toContain("alloc-count-0");
    submitted = allocations;
    expect(submitted).toEqual([2, 2]);

    // Mobile narrow-screen allocation: hides horizontal stepper, shows current and projected HP and corner - button
    const mobileHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "opp",
        slot: 1,
        entity: oppActive,
        card: pool.catalog[oppActive.print]!,
        catalog: pool.catalog,
        width: 56,
        isMobile: true,
        toolsSuppressed: false,
        validTarget: true,
        allocation: {
          count: 2,
          canInc: true,
          canDec: true,
          onInc: () => {},
          onDec: () => {},
        },
        onClick: () => {},
      }),
    );
    expect(mobileHtml).toContain("alloc-mobile-pill-1");
    expect(mobileHtml).toContain(`HP ${oppActive.hp} → ${Math.max(0, oppActive.hp - 20)}`);
    expect(mobileHtml).toContain("alloc-dec-1");
    expect(mobileHtml).not.toContain("alloc-inc-1");

    // Mobile count=0 hides corner - button; lethal count shows 昏厥
    const mobileZeroHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "opp",
        slot: 1,
        entity: oppActive,
        card: pool.catalog[oppActive.print]!,
        catalog: pool.catalog,
        width: 56,
        isMobile: true,
        toolsSuppressed: false,
        validTarget: true,
        allocation: {
          count: 0,
          canInc: true,
          canDec: false,
          onInc: () => {},
          onDec: () => {},
        },
        onClick: () => {},
      }),
    );
    expect(mobileZeroHtml).toContain("alloc-mobile-pill-1");
    expect(mobileZeroHtml).not.toContain("alloc-dec-1");

    const mobileKoHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "opp",
        slot: 1,
        entity: oppActive,
        card: pool.catalog[oppActive.print]!,
        catalog: pool.catalog,
        width: 56,
        isMobile: true,
        toolsSuppressed: false,
        validTarget: true,
        allocation: {
          count: 7,
          canInc: false,
          canDec: true,
          onInc: () => {},
          onDec: () => {},
        },
        onClick: () => {},
      }),
    );
    expect(mobileKoHtml).toContain("昏厥");
    expect(mobileKoHtml).toContain("alloc-dec-1");
  });

  test("D1-5 & D1-6: bench overflow is board-direct, non-bench overflow stays modal with canPeek, search modal exposes peek + pzoom, and empty bench skips context popover", () => {
    const state = buildState(["cn:17534"], ["cn:17534"]);
    const env = envFor(state, "A");

    const benchOverflow: PlayerPrompt = {
      seat: "A",
      generation: 10,
      kind: "overflow",
      overflow: { kind: "bench" },
      options: [0, 1, 2, 3, 4],
      min: 1,
      max: 1,
      exact: 1,
    };
    const toolsOverflow: PlayerPrompt = {
      seat: "A",
      generation: 11,
      kind: "overflow",
      overflow: { kind: "tools", target: 0 },
      options: [0, 1],
      min: 1,
      max: 1,
      exact: 1,
    };

    expect(isBoardDirectPrompt(benchOverflow)).toBe(true);
    expect(canPeekBoard(benchOverflow, benchOverflow, false)).toBe(false);
    expect(
      renderToStaticMarkup(
        createElement(BattlePromptModals, {
          seat: "A",
          envelope: { ...env, prompt: benchOverflow },
          cardBackId: "classic-blue",
          isMobile: false,
          boardDirectHandled: true,
          onSubmitDecision: () => {},
        }),
      ),
    ).toBe("");

    expect(isBoardDirectPrompt(toolsOverflow)).toBe(false);
    expect(canPeekBoard(toolsOverflow, null, false)).toBe(true);
    const toolsModalHtml = renderToStaticMarkup(
      createElement(BattlePromptModals, {
        seat: "A",
        envelope: { ...env, prompt: toolsOverflow },
        cardBackId: "classic-blue",
        isMobile: false,
        boardDirectHandled: true,
        onSubmitDecision: () => {},
      }),
    );
    expect(toolsModalHtml).toContain('data-testid="peek-board"');
    expect(toolsModalHtml).toContain("看场");

    // Search modal renders header peek button and corner zoom button (.pzoom) for selectable cards
    const searchPrompt: PlayerPrompt = {
      seat: "A",
      generation: 12,
      kind: "select_cards",
      zone: "deck",
      candidates: [
        { searchRef: "deck-A-12-0-0", print: "cn:17534" },
        { searchRef: "deck-A-12-0-1", print: "cn:21850" },
      ],
      options: ["deck-A-12-0-0"],
      min: 0,
      max: 1,
    };
    const searchHtml = renderToStaticMarkup(
      createElement(BattlePromptModals, {
        seat: "A",
        envelope: { ...env, prompt: searchPrompt },
        cardBackId: "classic-blue",
        isMobile: false,
        boardDirectHandled: true,
        onSubmitDecision: () => {},
      }),
    );
    expect(searchHtml).toContain('data-testid="peek-board"');
    expect(searchHtml).toContain('data-testid="search-zoom-deck-A-12-0-0"');
    expect(searchHtml).toContain("cursor:zoom-in");

    // D1-5: ordinary bench Pokemon without abilities has no context popover
    const selfPlayerWithBench = {
      ...env.view.players.A,
      bench: [env.view.players.A.active!],
    };
    expect(slotHasContextActions(0, false, selfPlayerWithBench, [])).toBe(true);
    expect(slotHasContextActions(1, false, selfPlayerWithBench, [])).toBe(false);
    expect(
      slotHasContextActions(1, false, selfPlayerWithBench, [
        { kind: "ability", target: 1, slot: "F0001" },
      ]),
    ).toBe(true);
  });

  test("D1-7 & D1-8: attack disabled reason distinguishes attribute mismatch, fallback renders unknown legal attacks, and soloAutoSwitch persists", () => {
    const state = buildState(["cn:17534"], ["cn:17534"]);
    const env = envFor(state, "A");
    const activeBase = env.view.players.A.active!;
    if ("faceDown" in activeBase) throw Error("expected live entity");

    const fireUnits: EnergyAttributeCode[][] = [[2], [2], [2]];
    const mismatchedEntity = {
      ...activeBase,
      print: "cn:12713", // 沙奈朵ex: cost [5, 5, 11]
      energyUnits: fireUnits, // 3 Fire energies: enough count, wrong attribute
    };
    expect(canSatisfyEnergyCost([5, 5, 11], [[2], [2], [2]])).toBe(false);
    expect(canSatisfyEnergyCost([5, 5, 11], [[5], [5], [2]])).toBe(true);
    expect(
      getAttackDisabledReason({
        isMyTurn: true,
        turn: 2,
        firstPlayer: "B",
        seat: "A",
        entity: mismatchedEntity,
        attackCost: [5, 5, 11],
      }),
    ).toBe("能量属性不满足");
    expect(
      getAttackDisabledReason({
        isMyTurn: true,
        turn: 2,
        firstPlayer: "B",
        seat: "A",
        entity: { ...mismatchedEntity, energyUnits: [[5], [5]] },
        attackCost: [5, 5, 11],
      }),
    ).toBe("能量不足");

    // BattleBoardOverlays renders attribute mismatch reason AND fallback legal attack not in card.attacksSummary
    const overlayHtml = renderToStaticMarkup(
      createElement(BattleBoardOverlays, {
        boardRef: { current: null },
        isMobile: false,
        isSpectator: false,
        seat: "A",
        oppSeat: "B",
        oppName: "对手",
        envelope: {
          ...env,
          view: {
            ...env.view,
            turn: 2,
            firstPlayer: "B",
            players: {
              ...env.view.players,
              A: { ...env.view.players.A, active: mismatchedEntity },
            },
          },
        },
        catalog: pool.catalog,
        selfPlayer: { ...env.view.players.A, active: mismatchedEntity },
        oppPlayer: env.view.players.B,
        legalActions: [{ kind: "attack", attack: "CUSTOM_FALLBACK_ATK" }],
        isMyTurn: true,
        mode: { kind: "context", slot: 0 },
        selected: { kind: "field", owner: "self", slot: 0, printId: "cn:12713" },
        activePrompt: null,
        retreatAnalysis: analyzeRetreatState([], mismatchedEntity, []),
        retreatActions: [],
        scriptActions: [],
        scriptChoiceCount: 0,
        validHandTargetCount: 0,
        allocations: [],
        evolveBenchSelected: [],
        overflowBenchSelected: [],
        transferSourceSlot: null,
        transferTargetSlot: null,
        transferHoverSlot: null,
        otherSeatPending: false,
        commandPending: false,
        askAttack: false,
        onSetMode: () => {},
        onCancelMode: () => {},
        onFireAction: () => {},
        onRequestConfirmAttack: () => {},
        onSubmitDecision: () => {},
        onResetAllocations: () => {},
        onResetOverflowBench: () => {},
        onToggleRetreatDiscard: () => {},
        onStartRetreat: () => {},
        onOpenMobileInspector: () => {},
        onZoomCard: () => {},
        onSwitchSeat: () => {},
      }),
    );
    expect(overlayHtml).toContain("能量属性不满足");
    expect(overlayHtml).toContain('data-testid="attack-btn-CUSTOM_FALLBACK_ATK"');

    // D1-8: sanitizePersistedSlice persists soloAutoSwitch (default true)
    expect(sanitizePersistedSlice({ soloAutoSwitch: false }).soloAutoSwitch).toBe(false);
    expect(sanitizePersistedSlice({}).soloAutoSwitch).toBe(true);
  });

  test("D2-1: tool-peek corner card, lock/multi-tool badges, evolution depth layers, and special condition visuals", () => {
    const state = buildState(["cn:17534"], ["cn:17534"]);
    const env = envFor(state, "A");
    const activeBase = env.view.players.A.active!;
    if ("faceDown" in activeBase) throw Error("expected live entity");

    const toolCard = Object.values(pool.catalog).find(
      (c) => c.category === "trainer" && c.subtype === "pokemon_tool",
    )!;
    const toolEntity = {
      ...activeBase,
      attachments: [toolCard.printId, toolCard.printId],
      roles: ["pokemon_tool", "pokemon_tool"] as ("pokemon_tool" | "energy")[],
      forms: [["cn:17534"], ["cn:17535"], ["cn:17606"]],
      statuses: ["sleep", "paralysis", "confusion"] as ("sleep" | "paralysis" | "confusion")[],
    };

    const hud = buildHudFromProjectedEntity(pool.catalog, toolEntity, false, false);
    expect(hud.toolPrints).toEqual([toolCard.printId, toolCard.printId]);
    expect(hud.evolutionDepth).toBe(3);

    const fieldHtml = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "self",
        slot: 0,
        entity: toolEntity,
        card: pool.catalog["cn:17606"]!,
        catalog: pool.catalog,
        width: 110,
        isMobile: false,
        toolsSuppressed: true,
        onClick: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(fieldHtml).toContain('data-testid="tool-peek-self-0"');
    expect(fieldHtml).toContain('data-testid="tool-peek-lock-self-0"');
    expect(fieldHtml).toContain('data-testid="tool-peek-qty-self-0"');
    expect(fieldHtml).toContain("×2");

    const faceHtml = renderToStaticMarkup(
      createElement(CardFace, {
        card: pool.catalog["cn:17606"]!,
        width: 110,
        density: "compact",
        hud,
      }),
    );
    expect(faceHtml).toContain("has-evo");
    expect(faceHtml).toContain("has-evo2");
    expect(faceHtml).toContain("cond-sleep");
    expect(faceHtml).toContain("cond-paralysis");
    expect(faceHtml).toContain("cond-confusion");
    expect(faceHtml).not.toContain("道具 ×");
  });

  test("D2-2: incremental event FX extracts opponent spotlight and damage floats; overlays/field/stadium render visual feedback", () => {
    const state = buildState(["cn:17534"], ["cn:17534"]);
    const env = envFor(state, "A");
    const activeBase = env.view.players.A.active!;
    if ("faceDown" in activeBase) throw Error("expected live entity");

    const trainerCard = Object.values(pool.catalog).find(
      (c) => c.category === "trainer" && c.subtype === "supporter",
    )!;
    const stadiumCard = Object.values(pool.catalog).find(
      (c) => c.category === "trainer" && c.subtype === "stadium",
    )!;

    const fx = extractIncrementalBattleFx({
      newEvents: [
        { type: "trainerUsed", seat: "B", prints: [trainerCard.printId] },
        { type: "damage", seat: "A", target: "active", D6: 120 },
      ],
      seat: "A",
      envelope: env,
      catalog: pool.catalog,
      prevDamageMap: new Map([["opp:1", { print: "cn:17534", damage: 0 }]]),
      nextDamageMap: new Map([["opp:1", { print: "cn:17534", damage: 30 }]]),
      sameSeat: true,
      seqKey: "5-2",
    });

    expect(fx.spotlight?.card.printId).toBe(trainerCard.printId);
    expect(fx.spotlight?.tag).toBe("对手使用");
    expect(fx.floats["self:0"]?.text).toBe("-120");
    expect(fx.floats["opp:1"]?.text).toBe("-30");

    const cardWithFloat = renderToStaticMarkup(
      createElement(BattleFieldCard, {
        owner: "self",
        slot: 0,
        entity: activeBase,
        card: pool.catalog[activeBase.print]!,
        catalog: pool.catalog,
        width: 110,
        isMobile: false,
        toolsSuppressed: false,
        damageFloat: fx.floats["self:0"] ?? null,
        onClick: () => {},
      }),
    );
    expect(cardWithFloat).toContain('data-testid="damage-float-self-0"');
    expect(cardWithFloat).toContain("-120");
    expect(cardWithFloat).toContain("opd-hit-shake");

    const overlayWithSpot = renderToStaticMarkup(
      createElement(BattleBoardOverlays, {
        boardRef: { current: null },
        isMobile: false,
        isSpectator: false,
        seat: "A",
        oppSeat: "B",
        oppName: "对手",
        envelope: env,
        catalog: pool.catalog,
        selfPlayer: env.view.players.A,
        oppPlayer: env.view.players.B,
        legalActions: [],
        isMyTurn: true,
        mode: { kind: "idle" },
        selected: null,
        activePrompt: null,
        retreatAnalysis: analyzeRetreatState([], activeBase, []),
        retreatActions: [],
        scriptActions: [],
        scriptChoiceCount: 0,
        validHandTargetCount: 0,
        allocations: [],
        evolveBenchSelected: [],
        overflowBenchSelected: [],
        transferSourceSlot: null,
        transferTargetSlot: null,
        transferHoverSlot: null,
        spotlight: fx.spotlight,
        otherSeatPending: false,
        commandPending: false,
        askAttack: false,
        onSetMode: () => {},
        onCancelMode: () => {},
        onFireAction: () => {},
        onRequestConfirmAttack: () => {},
        onSubmitDecision: () => {},
        onResetAllocations: () => {},
        onResetOverflowBench: () => {},
        onToggleRetreatDiscard: () => {},
        onStartRetreat: () => {},
        onOpenMobileInspector: () => {},
        onZoomCard: () => {},
        onSwitchSeat: () => {},
      }),
    );
    expect(overlayWithSpot).toContain('data-testid="opponent-spotlight"');
    expect(overlayWithSpot).toContain(trainerCard.name);

    const seamHtml = renderToStaticMarkup(
      createElement(BattleCenterSeam, {
        isMobile: false,
        isSpectator: false,
        mobileGuideBanner: null,
        stadiumCard,
        toolsSuppressed: false,
        useStadium: { kind: "use_stadium" },
        turnBadge: null,
        passAction: { kind: "pass" },
        onSelectStadium: () => {},
        onFireAction: () => {},
      }),
    );
    expect(seamHtml).toContain("table-stadium-card can-abi");
    expect(seamHtml).toContain('data-testid="stadium-ability-dot"');
  });

  test("D2-3: structured logs render clickable card chips and provisional coins render pure SVG medallions", () => {
    const state = buildState(["cn:17534"], ["cn:17534"]);
    const env = envFor(state, "A");
    const supporter = Object.values(pool.catalog).find(
      (c) => c.category === "trainer" && c.subtype === "supporter",
    )!;

    const segments = describeProjectedEventSegments(
      { type: "trainerUsed", seat: "A", prints: [supporter.printId] },
      (s) => `座席 ${s}`,
      (pid) => pool.catalog[pid]?.name ?? `#${pid}`,
    );
    expect(segments.some((s) => s.kind === "card" && s.printId === supporter.printId)).toBe(true);

    const logHtml = renderToStaticMarkup(
      createElement(BattleLogSection, {
        logs: [
          {
            id: "log-1",
            turn: 1,
            seat: "A",
            text: `座席 A 使用 ${supporter.name}`,
            segments,
          },
        ],
        filter: "全部",
        catalog: pool.catalog,
        onChangeFilter: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(logHtml).toContain(`data-testid="log-card-chip-${supporter.printId}"`);
    expect(logHtml).toContain('class="log-card"');

    const rerollPrompt: PlayerPrompt = {
      seat: "A",
      generation: 15,
      kind: "resolve",
      reason: "reroll",
      options: ["keep", "reroll"],
      max: 1,
    };
    const coinHtml = renderToStaticMarkup(
      createElement(BattlePromptModals, {
        seat: "A",
        envelope: {
          ...env,
          prompt: rerollPrompt,
          view: { ...env.view, provisionalCoins: [true, false] },
        },
        cardBackId: "classic-blue",
        isMobile: false,
        animationSpeed: "fast",
        boardDirectHandled: true,
        onSubmitDecision: () => {},
      }),
    );
    expect(coinHtml).toContain('data-testid="provisional-coins-stage"');
    expect(coinHtml).toContain('data-testid="provisional-coin-0"');
    expect(coinHtml).toContain('data-coin-face="heads"');
    expect(coinHtml).toContain('data-testid="provisional-coin-1"');
    expect(coinHtml).toContain('data-coin-face="tails"');
    expect(coinHtml).toContain("保持当前结果");
    expect(coinHtml).toContain("发动重掷");
    expect(coinHtml).toContain('data-decision-mode="symmetric"');
    expect(coinHtml).not.toContain("选项 1（keep）");
    expect(coinHtml).toContain("<svg");
    expect(
      /[\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]/u.test(coinHtml),
    ).toBe(false);
  });

  test("B1-1: buildEntityZoomCollection groups Stage 2 forms, tools (suppressed/active), energies & non-energy role attachments with accurate focus index", () => {
    const charjabugPrintId = "cn:99001";
    const extendedCatalog = {
      ...pool.catalog,
      [charjabugPrintId]: {
        ...pool.catalog["cn:17534"]!,
        printId: charjabugPrintId,
        name: "虫电宝",
        category: "pokemon" as const,
        stage: "stage1" as const,
      },
    };
    const entity = {
      print: "cn:17606", // 多龙巴鲁托ex (stage2, base HP 320)
      hp: 290,
      maxHp: 370, // +50 HP bonus from 勇气护符
      retreatCost: 1,
      energyUnits: [
        [5],
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        [4],
        [4],
        [5],
      ],
      attachmentEnergyUnits: [1, 0, 2, 2, 1],
      statuses: [],
      roles: ["basic_energy", "pokemon_tool", "special_energy", "special_energy", "basic_energy"],
      forms: [["cn:17534"], ["cn:17535"], ["cn:17606"]],
      // Intentionally interleave energies & tool to verify canonical group ordering
      attachments: ["cn:21850", "cn:21090", "cn:20668", charjabugPrintId, "cn:12875"],
    };

    const activeCollection = buildEntityZoomCollection({
      entity,
      owner: "self",
      slot: 0,
      catalog: extendedCatalog,
      toolsSuppressed: false,
    });
    expect(activeCollection).not.toBeNull();
    expect(activeCollection!.title).toBe("多龙巴鲁托ex");
    expect(activeCollection!.subtitle).toBe("我方 · 战斗场 · HP 290/370 (+50) · 撤退 1");
    expect(activeCollection!.initialIndex).toBe(0);
    expect(activeCollection!.items.map((item) => item.group)).toEqual([
      "pokemon",
      "base",
      "base",
      "tool",
      "energy",
      "energy",
      "energy",
      "energy",
    ]);
    expect(activeCollection!.items.map((item) => item.card.printId)).toEqual([
      "cn:17606",
      "cn:17535",
      "cn:17534",
      "cn:21090",
      "cn:21850",
      "cn:20668",
      charjabugPrintId,
      "cn:12875",
    ]);
    expect(
      activeCollection!.items.map((item) => ({
        roleLabel: item.roleLabel,
        badge: item.badge,
        dimmed: item.dimmed,
      })),
    ).toEqual([
      { roleLabel: "当前形态", badge: "2 阶", dimmed: undefined },
      { roleLabel: "进化底座", badge: "1 阶", dimmed: undefined },
      { roleLabel: "进化底座", badge: "基础", dimmed: undefined },
      { roleLabel: "宝可梦道具", badge: undefined, dimmed: false },
      { roleLabel: "基本能量", badge: "提供 1 能", dimmed: undefined },
      { roleLabel: "特殊能量", badge: "提供 2 能", dimmed: undefined },
      { roleLabel: "充当能量", badge: "提供 2 能", dimmed: undefined },
      { roleLabel: "充当能量", badge: "提供 1 能", dimmed: undefined },
    ]);

    // toolsSuppressed: true marks tool item dimmed with 道具失效 badge, and focusGroup/focusPrintId pick exact initialIndex
    const suppressedToolFocus = buildEntityZoomCollection({
      entity,
      owner: "opp",
      slot: 2,
      catalog: extendedCatalog,
      toolsSuppressed: true,
      focusGroup: "tool",
      focusPrintId: "cn:21090",
    });
    expect(suppressedToolFocus).not.toBeNull();
    expect(suppressedToolFocus!.subtitle).toBe("对手 · 备战 2 · HP 290/370 (+50) · 撤退 1");
    expect(suppressedToolFocus!.initialIndex).toBe(3);
    expect(suppressedToolFocus!.items[3]).toMatchObject({
      group: "tool",
      roleLabel: "宝可梦道具",
      badge: "道具失效",
      dimmed: true,
    });

    const focusByPrint = buildEntityZoomCollection({
      entity,
      owner: "self",
      slot: 0,
      catalog: extendedCatalog,
      toolsSuppressed: false,
      focusPrintId: "cn:20668",
    });
    expect(focusByPrint!.initialIndex).toBe(5);

    const focusByGroupOnly = buildEntityZoomCollection({
      entity,
      owner: "self",
      slot: 0,
      catalog: extendedCatalog,
      toolsSuppressed: false,
      focusGroup: "energy",
    });
    expect(focusByGroupOnly!.initialIndex).toBe(4);

    const focusBasePrint = buildEntityZoomCollection({
      entity,
      owner: "self",
      slot: 0,
      catalog: extendedCatalog,
      toolsSuppressed: false,
      focusGroup: "base",
      focusPrintId: "cn:17534",
    });
    expect(focusBasePrint!.initialIndex).toBe(2);
  });

  test("B1-2: CardZoomModal collection mode SSR renders role pill, nav controls, thumbnail strip, and zero Emoji", () => {
    const entity = {
      print: "cn:17606",
      hp: 320,
      maxHp: 320,
      retreatCost: 1,
      energyUnits: [[5], [5]],
      attachmentEnergyUnits: [0, 2],
      statuses: [],
      roles: ["pokemon_tool", "special_energy"],
      forms: [["cn:17534"], ["cn:17535"], ["cn:17606"]],
      attachments: ["cn:21090", "cn:20668"],
    };
    const collection = buildEntityZoomCollection({
      entity,
      owner: "self",
      slot: 0,
      catalog: pool.catalog,
      toolsSuppressed: true,
      focusGroup: "tool",
    })!;

    const html = renderToStaticMarkup(
      createElement(CardZoomModal, {
        collection,
        onClose: () => {},
      }),
    );
    expect(html).toContain('data-testid="card-zoom-modal"');
    expect(html).toContain('data-testid="zoom-active-role"');
    expect(html).toContain("宝可梦道具");
    expect(html).toContain("道具失效");
    expect(html).toContain('data-testid="zoom-prev-btn"');
    expect(html).toContain('data-testid="zoom-next-btn"');
    expect(html).toContain('data-testid="zoom-collection-strip"');
    expect(html).toContain("能量·2能");
    expect(html).not.toContain("能量 ×2");
    for (let idx = 0; idx < collection.items.length; idx += 1) {
      expect(html).toContain(`data-testid="zoom-collection-item-${idx}"`);
    }
    expect(/[\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]/u.test(html)).toBe(
      false,
    );

    // Single-card collection omits nav buttons and strip while retaining modal & active role pill
    const singleCollection = buildEntityZoomCollection({
      entity: {
        ...entity,
        print: "cn:17534",
        forms: [["cn:17534"]],
        attachments: [],
        roles: [],
        energyUnits: [],
        attachmentEnergyUnits: [],
      },
      owner: "self",
      slot: 0,
      catalog: pool.catalog,
      toolsSuppressed: false,
    })!;
    const singleHtml = renderToStaticMarkup(
      createElement(CardZoomModal, {
        collection: singleCollection,
        onClose: () => {},
      }),
    );
    expect(singleHtml).toContain('data-testid="card-zoom-modal"');
    expect(singleHtml).toContain('data-testid="zoom-active-role"');
    expect(singleHtml).not.toContain('data-testid="zoom-prev-btn"');
    expect(singleHtml).not.toContain('data-testid="zoom-next-btn"');
    expect(singleHtml).not.toContain('data-testid="zoom-collection-strip"');
  });

  test("B2-1: BattleTimerPill highlights tickingSeat and low-time warning; resolvePlayerAvatarAttribute differentiates standard vs solo mirror", () => {
    const playerTimerHtml = renderToStaticMarkup(
      createElement(BattleTimerPill, {
        timers: { A: 45, B: 600, tickingSeat: "A" },
        seat: "A",
        oppSeat: "B",
        isSpectator: false,
      }),
    );
    expect(playerTimerHtml).toContain('data-testid="battle-timers"');
    expect(playerTimerHtml).toContain('class="timer-seg ticking low"');
    expect(playerTimerHtml).toContain('data-timer-side="self" data-ticking="true" data-low="true"');
    expect(playerTimerHtml).toContain("<em>我</em><b>00:45</b>");
    expect(playerTimerHtml).toContain(
      'data-timer-side="opp" data-ticking="false" data-low="false"',
    );
    expect(playerTimerHtml).toContain("<em>敌</em><b>10:00</b>");

    const spectatorCompactHtml = renderToStaticMarkup(
      createElement(BattleTimerPill, {
        timers: { A: 120, B: 59, tickingSeat: "B" },
        seat: "A",
        oppSeat: "B",
        isSpectator: true,
        compact: true,
      }),
    );
    expect(spectatorCompactHtml).toContain('class="battle-timer-pill compact"');
    expect(spectatorCompactHtml).toContain("<em>A</em><b>02:00</b>");
    expect(spectatorCompactHtml).toContain("<em>B</em><b>00:59</b>");
    expect(spectatorCompactHtml).toContain(
      'data-timer-side="opp" data-ticking="true" data-low="true"',
    );

    // Standard match keeps user's avatar on self and picks a contrasting opponent avatar
    expect(
      resolvePlayerAvatarAttribute({
        side: "self",
        rowSeat: "A",
        accountAvatar: "fire",
        isSoloMirror: false,
      }),
    ).toBe("fire");
    expect(
      resolvePlayerAvatarAttribute({
        side: "opp",
        rowSeat: "B",
        accountAvatar: "fire",
        isSoloMirror: false,
      }),
    ).toBe("psychic");
    expect(
      resolvePlayerAvatarAttribute({
        side: "opp",
        rowSeat: "B",
        accountAvatar: "psychic",
        isSoloMirror: false,
      }),
    ).toBe("water");

    // Solo mirror binds Seat A to accountAvatar and Seat B to a distinct water/fire fallback
    expect(
      resolvePlayerAvatarAttribute({
        side: "opp",
        rowSeat: "A",
        accountAvatar: "fire",
        isSoloMirror: true,
      }),
    ).toBe("fire");
    expect(
      resolvePlayerAvatarAttribute({
        side: "self",
        rowSeat: "B",
        accountAvatar: "fire",
        isSoloMirror: true,
      }),
    ).toBe("water");
    expect(
      resolvePlayerAvatarAttribute({
        side: "self",
        rowSeat: "B",
        accountAvatar: "water",
        isSoloMirror: true,
      }),
    ).toBe("fire");
  });

  test("B2-2: TurnQuotaStrip renders <button> on Mobile and <span> on Desktop; BattleInspectorPanel renders empty-active fallback", () => {
    const state = buildState(["cn:17534", "cn:21850"], ["cn:17534"]);
    const env = envFor(state, "A");

    const desktopStripHtml = renderToStaticMarkup(
      createElement(TurnQuotaStrip, {
        selfPlayer: env.view.players.A,
        view: env.view,
        seat: "A",
        isMyTurn: true,
        isMobile: false,
      }),
    );
    expect(desktopStripHtml).toMatch(/<span[^>]*data-testid="quota-attach"/);
    expect(desktopStripHtml).not.toContain("<button");

    const mobileStripHtml = renderToStaticMarkup(
      createElement(TurnQuotaStrip, {
        selfPlayer: env.view.players.A,
        view: env.view,
        seat: "A",
        isMyTurn: true,
        isMobile: true,
      }),
    );
    expect(mobileStripHtml).toMatch(/<button[^>]*data-testid="quota-attach"/);

    // Inspector renders non-empty fallback when selected === null and selfPlayer.active === null
    const emptyActiveHtml = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: false,
        seat: "A",
        view: env.view,
        selfPlayer: { ...env.view.players.A, active: null },
        oppPlayer: env.view.players.B,
        catalog: pool.catalog,
        legalActions: [],
        isMyTurn: true,
        selected: null,
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: () => {},
        onOpenCostTray: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(emptyActiveHtml).toContain('data-testid="inspector-empty-active"');
    expect(emptyActiveHtml).toContain("我方战斗场空位");
    expect(emptyActiveHtml).toContain("请从备战区推上宝可梦");

    const spectatorEmptyHtml = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: true,
        seat: "A",
        view: env.view,
        selfPlayer: { ...env.view.players.A, active: null },
        oppPlayer: { ...env.view.players.B, active: null },
        catalog: pool.catalog,
        legalActions: [],
        isMyTurn: false,
        selected: null,
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: () => {},
        onOpenCostTray: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(spectatorEmptyHtml).toContain('data-testid="inspector-empty-active"');
    expect(spectatorEmptyHtml).toContain("等待选手从备战区推上宝可梦");
  });

  test("B2-3: BattleRightSidebar collapse button & BattleCollapsedChrome pure-arena dock/HUD/floating log (player vs spectator)", () => {
    const state = buildState(["cn:17534", "cn:21850"], ["cn:17534"]);
    const env = envFor(state, "A");
    const sampleLogs = [{ id: "log-1", turn: 1, seat: "A" as const, text: "选手 A 结束回合" }];

    const sidebarHtml = renderToStaticMarkup(
      createElement(BattleRightSidebar, {
        sidebarWidth: 320,
        isSpectator: false,
        controls: createElement("div", null, "ctl"),
        soloBar: null,
        playersEl: createElement("div", null, "players"),
        quotaStrip: createElement("div", null, "quota"),
        inspectorEl: createElement("div", null, "inspector"),
        logs: sampleLogs,
        logFilter: "全部",
        catalog: pool.catalog,
        onChangeLogFilter: () => {},
        onRequestConcede: () => {},
        onCollapseSidebar: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(sidebarHtml).toContain('data-testid="battle-right-sidebar"');
    expect(sidebarHtml).toContain('data-testid="concede-btn"');
    expect(sidebarHtml).toContain('data-testid="collapse-sidebar-btn"');

    const collapsedPlayerHtml = renderToStaticMarkup(
      createElement(BattleCollapsedChrome, {
        isSpectator: false,
        isSoloMirror: true,
        seat: "A",
        oppSeat: "B",
        selfName: "选手甲",
        oppName: "选手乙",
        selfPlayer: env.view.players.A,
        oppPlayer: env.view.players.B,
        currentTurnSeat: "A",
        accountAvatar: "fire",
        timers: { A: 300, B: 300, tickingSeat: "A" },
        soloBar: null,
        quotaStrip: createElement("div", { "data-testid": "quota-stub" }),
        floatingLogOpen: true,
        logs: sampleLogs,
        logFilter: "全部",
        catalog: pool.catalog,
        onExpandSidebar: () => {},
        onToggleFloatingLog: () => {},
        onCloseFloatingLog: () => {},
        onOpenSettings: () => {},
        onLeaveBattle: () => {},
        onRequestConcede: () => {},
        onChangeLogFilter: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(collapsedPlayerHtml).toContain('data-testid="collapsed-match-hud"');
    expect(collapsedPlayerHtml).toContain('data-testid="collapsed-battle-dock"');
    expect(collapsedPlayerHtml).toContain('data-testid="expand-sidebar-btn"');
    expect(collapsedPlayerHtml).toContain('data-testid="collapsed-log-btn"');
    expect(collapsedPlayerHtml).toContain('data-testid="battle-leave-btn"');
    expect(collapsedPlayerHtml).toContain('data-testid="concede-btn"');
    expect(collapsedPlayerHtml).toContain('data-testid="floating-log-window"');
    expect(collapsedPlayerHtml).toContain('data-testid="close-floating-log-btn"');
    expect(collapsedPlayerHtml).toContain("选手 A 结束回合");

    const collapsedSpectatorHtml = renderToStaticMarkup(
      createElement(BattleCollapsedChrome, {
        isSpectator: true,
        isSoloMirror: false,
        seat: "A",
        oppSeat: "B",
        selfName: "选手甲",
        oppName: "选手乙",
        selfPlayer: env.view.players.A,
        oppPlayer: env.view.players.B,
        currentTurnSeat: "A",
        accountAvatar: "fire",
        timers: { A: 300, B: 300, tickingSeat: "A" },
        soloBar: null,
        quotaStrip: createElement("div", { "data-testid": "quota-stub" }),
        floatingLogOpen: false,
        logs: sampleLogs,
        logFilter: "全部",
        catalog: pool.catalog,
        onExpandSidebar: () => {},
        onToggleFloatingLog: () => {},
        onCloseFloatingLog: () => {},
        onOpenSettings: () => {},
        onLeaveBattle: () => {},
        onRequestConcede: () => {},
        onChangeLogFilter: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(collapsedSpectatorHtml).toContain('data-testid="collapsed-battle-dock"');
    expect(collapsedSpectatorHtml).toContain('data-testid="collapsed-match-hud"');
    expect(collapsedSpectatorHtml).toContain('data-testid="expand-sidebar-btn"');
    expect(collapsedSpectatorHtml).toContain('data-testid="collapsed-log-btn"');
    expect(collapsedSpectatorHtml).not.toContain('data-testid="battle-leave-btn"');
    expect(collapsedSpectatorHtml).not.toContain('data-testid="concede-btn"');
    expect(collapsedSpectatorHtml).not.toContain('data-testid="floating-log-window"');
  });

  test("B2-4: dojoStore persists and sanitizes battleAskAttack, battleAimLine, and battleSidebarCollapsed", () => {
    // Defaults & corrupted value repair
    const defaults = sanitizePersistedSlice({});
    expect(defaults.battleAskAttack).toBe(false);
    expect(defaults.battleAimLine).toBe(true);
    expect(defaults.battleSidebarCollapsed).toBe(false);

    const corrupted = sanitizePersistedSlice({
      battleAskAttack: "yes",
      battleAimLine: 0,
      battleSidebarCollapsed: null,
    });
    expect(corrupted.battleAskAttack).toBe(false);
    expect(corrupted.battleAimLine).toBe(true);
    expect(corrupted.battleSidebarCollapsed).toBe(false);

    const preserved = sanitizePersistedSlice({
      battleAskAttack: true,
      battleAimLine: false,
      battleSidebarCollapsed: true,
    });
    expect(preserved.battleAskAttack).toBe(true);
    expect(preserved.battleAimLine).toBe(false);
    expect(preserved.battleSidebarCollapsed).toBe(true);

    // Store setters read/write cleanly
    const before = useDojoStore.getState();
    try {
      useDojoStore.getState().setBattleAskAttack(true);
      useDojoStore.getState().setBattleAimLine(false);
      useDojoStore.getState().setBattleSidebarCollapsed(true);

      const updated = useDojoStore.getState();
      expect(updated.battleAskAttack).toBe(true);
      expect(updated.battleAimLine).toBe(false);
      expect(updated.battleSidebarCollapsed).toBe(true);
    } finally {
      useDojoStore.setState(before);
    }
  });

  test("S2-1: resolveBattleViewportMode separates layout orientation from touch interaction", () => {
    expect(
      resolveBattleViewportMode({
        isMobile: false,
        viewport: { w: 1280, h: 800 },
        isCoarsePointer: false,
      }),
    ).toEqual({
      isTouchInput: false,
      isPortraitBoard: false,
      isLandscapeTouch: false,
      forcePureArena: false,
    });

    expect(
      resolveBattleViewportMode({
        isMobile: true,
        viewport: { w: 390, h: 844 },
        isCoarsePointer: true,
      }),
    ).toEqual({
      isTouchInput: true,
      isPortraitBoard: true,
      isLandscapeTouch: false,
      forcePureArena: false,
    });

    expect(
      resolveBattleViewportMode({
        isMobile: true,
        viewport: { w: 844, h: 390 },
        isCoarsePointer: true,
      }),
    ).toEqual({
      isTouchInput: true,
      isPortraitBoard: false,
      isLandscapeTouch: true,
      forcePureArena: true,
    });

    expect(
      resolveBattleViewportMode({
        isMobile: false,
        viewport: { w: 1024, h: 768 },
        isCoarsePointer: true,
      }),
    ).toEqual({
      isTouchInput: true,
      isPortraitBoard: false,
      isLandscapeTouch: true,
      forcePureArena: false,
    });
  });

  test("S2-2: BattleCollapsedChrome switches expand-sidebar button to detail drawer trigger on forced pure arena", () => {
    const state = buildState(["cn:17534", "cn:21850"], ["cn:17534"]);
    const env = envFor(state, "A");
    const html = renderToStaticMarkup(
      createElement(BattleCollapsedChrome, {
        isSpectator: false,
        isSoloMirror: false,
        seat: "A",
        oppSeat: "B",
        selfName: "选手甲",
        oppName: "选手乙",
        selfPlayer: env.view.players.A,
        oppPlayer: env.view.players.B,
        currentTurnSeat: "A",
        accountAvatar: "fire",
        timers: { A: 300, B: 300, tickingSeat: "A" },
        soloBar: null,
        quotaStrip: createElement("div", { "data-testid": "quota-stub" }),
        floatingLogOpen: false,
        logs: [],
        logFilter: "全部",
        catalog: pool.catalog,
        canExpandSidebar: false,
        onOpenDetailSheet: () => {},
        onExpandSidebar: () => {},
        onToggleFloatingLog: () => {},
        onCloseFloatingLog: () => {},
        onOpenSettings: () => {},
        onLeaveBattle: () => {},
        onRequestConcede: () => {},
        onChangeLogFilter: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(html).toContain('data-testid="collapsed-detail-btn"');
    expect(html).not.toContain('data-testid="expand-sidebar-btn"');
  });

  test("S2-3: Mobile hand touch gesture allows wide diagonal play angles, preserves horizontal hand scroll, and supports diagonal drops", () => {
    // Non-scrollable hand: shallow diagonal and sideways thumb arcs enter drag immediately (no 45-deg cliff)
    expect(
      classifyTouchHandGesture({
        dx: 24,
        lift: 8, // ~18.4 deg
        canScrollLeft: false,
        canScrollRight: false,
        isCardSelected: false,
      }),
    ).toBe("drag");
    expect(
      classifyTouchHandGesture({
        dx: -20,
        lift: 3, // ~8.5 deg
        canScrollLeft: false,
        canScrollRight: false,
        isCardSelected: false,
      }),
    ).toBe("drag");
    expect(
      classifyTouchHandGesture({
        dx: 18,
        lift: -3, // brief slight thumb dip before curving up
        canScrollLeft: false,
        canScrollRight: false,
        isCardSelected: false,
      }),
    ).toBe("drag");
    // Straight downward pull waits instead of killing the gesture
    expect(
      classifyTouchHandGesture({
        dx: 1,
        lift: -14,
        canScrollLeft: false,
        canScrollRight: false,
        isCardSelected: false,
      }),
    ).toBe("wait");

    // Scrollable hand: >= 17 deg diagonal upward drags immediately (e.g. left card -> right bench ~22-30 deg)
    expect(
      classifyTouchHandGesture({
        dx: 24,
        lift: 9, // ~20.5 deg
        canScrollLeft: true,
        canScrollRight: true,
        isCardSelected: false,
      }),
    ).toBe("drag");
    expect(
      classifyTouchHandGesture({
        dx: -20,
        lift: 10, // ~26.6 deg
        canScrollLeft: true,
        canScrollRight: true,
        isCardSelected: false,
      }),
    ).toBe("drag");
    // Scrollable hand: flat horizontal swipe (< 17 deg) enters horizontal hand scroll
    expect(
      classifyTouchHandGesture({
        dx: -20,
        lift: 2, // ~5.7 deg
        canScrollLeft: true,
        canScrollRight: true,
        isCardSelected: false,
      }),
    ).toBe("scroll");
    // Scrollable hand at edge (cannot scroll in swipe direction): drags even at flat angle
    expect(
      classifyTouchHandGesture({
        dx: 20,
        lift: 2,
        canScrollLeft: false,
        canScrollRight: true,
        isCardSelected: false,
      }),
    ).toBe("drag");
    // Already-selected raised card on scrollable hand: always drags regardless of angle
    expect(
      classifyTouchHandGesture({
        dx: -22,
        lift: 1,
        canScrollLeft: true,
        canScrollRight: true,
        isCardSelected: true,
      }),
    ).toBe("drag");

    // Promotable scroll -> drag when user curves upward after a tiny initial horizontal wiggle
    expect(
      shouldPromoteHandScrollToDrag({
        dx: 22,
        lift: 24,
        scrolledPx: 12,
        clientY: 770,
        cardTop: 745,
      }),
    ).toBe(true);
    expect(
      shouldPromoteHandScrollToDrag({
        dx: 18,
        lift: 15,
        scrolledPx: 10,
        clientY: 738,
        cardTop: 745,
      }),
    ).toBe(true);
    // Genuine horizontal hand scroll (> 42px) never accidentally promotes into a card drag
    expect(
      shouldPromoteHandScrollToDrag({
        dx: -85,
        lift: 24,
        scrolledPx: 85,
        clientY: 730,
        cardTop: 745,
      }),
    ).toBe(false);

    // Diagonal mobile drag onto board is ready to play; returning to hand tray cancels cleanly
    expect(
      isDragDropReady({
        isTouch: true,
        dx: 92,
        lift: 38,
        cardHeight: 89,
        sensitivity: 1,
        elapsedMs: 240,
        onBoard: true,
        droppedOnBoard: true,
        blocked: false,
      }),
    ).toBe(true);
    expect(
      isDragDropReady({
        isTouch: true,
        dx: 20,
        lift: 8,
        cardHeight: 89,
        sensitivity: 1,
        elapsedMs: 240,
        onBoard: true,
        droppedOnBoard: false,
        blocked: false,
      }),
    ).toBe(false);
    expect(
      isDragDropReady({
        isTouch: true,
        dx: 92,
        lift: 60,
        cardHeight: 89,
        sensitivity: 1,
        elapsedMs: 240,
        onBoard: true,
        droppedOnBoard: true,
        blocked: true,
      }),
    ).toBe(false);
  });

  test("R1: Multi-unit energy cards group icons on board HUD and use unambiguous unit labels in inspector and retreat strip", () => {
    const entity = {
      print: "cn:17606",
      hp: 320,
      maxHp: 320,
      retreatCost: 2,
      energyUnits: [[11], [11]],
      attachmentEnergyUnits: [2],
      statuses: [],
      roles: ["special_energy"],
      forms: [["cn:17606"]],
      attachments: ["cn:20668"],
    };
    const hud = buildHudFromProjectedEntity(pool.catalog, entity, false, false);
    expect(hud.energyCodes).toEqual([11, 11]);
    expect(hud.energyGroups).toHaveLength(1);
    expect(hud.energyGroups![0]!.codes).toEqual([11, 11]);
    expect(hud.energyGroups![0]!.label).toContain("1 张 · 提供 2 能量");

    const cardHtml = renderToStaticMarkup(
      createElement(CardFace, {
        card: pool.catalog["cn:17606"]!,
        width: 104,
        density: "compact",
        hud,
      }),
    );
    expect(cardHtml).toContain('data-testid="energy-card-group"');

    const baseEnv = buildBattleViewEnvelope(
      opening({
        ...example(),
        content: pool.content,
        decks: {
          A: ["cn:17534", ...Array<string>(59).fill("cn:21850")],
          B: ["cn:17534", ...Array<string>(59).fill("cn:21850")],
        },
      }),
      { role: "player", seat: "A" },
      "solo_mirror",
      () => "test",
    );
    const selfPlayer = {
      ...baseEnv.view.players.A,
      active: {
        ...entity,
        energyUnits: [[11], [11]] as EnergyAttributeCode[][],
        statuses: [],
        conditions: { poison: null, burn: null, exclusive: null },
        cannotAttack: false,
        cannotRetreat: false,
        weaknessRemoved: false,
        weaknessOverride: null,
        roles: ["special_energy" as const],
      },
    };
    const inspectorHtml = renderToStaticMarkup(
      createElement(BattleInspectorPanel, {
        isMobile: false,
        isSpectator: false,
        seat: "A",
        view: { ...baseEnv.view, players: { ...baseEnv.view.players, A: selfPlayer } },
        selfPlayer,
        oppPlayer: baseEnv.view.players.B,
        catalog: pool.catalog,
        legalActions: [],
        isMyTurn: true,
        selected: { kind: "field", owner: "self", slot: 0, printId: "cn:17606" },
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: () => {},
        onOpenCostTray: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(inspectorHtml).toContain("已附着能量（1 张 · 共提供 2 能量）");
    expect(inspectorHtml).toContain("2能");
    expect(inspectorHtml).not.toContain("×2");

    const retreatActions: Extract<Action, { kind: "retreat" }>[] = [
      { kind: "retreat", bench: 0, discard: [0] },
    ];
    const retreatAnalysis = analyzeRetreatState(retreatActions, selfPlayer.active, []);
    const overlayHtml = renderToStaticMarkup(
      createElement(BattleBoardOverlays, {
        isMobile: false,
        isTouchInput: false,
        useSheetInspector: false,
        isSpectator: false,
        boardRef: { current: null },
        seat: "A",
        oppSeat: "B",
        oppName: "B·对手",
        envelope: baseEnv,
        catalog: pool.catalog,
        selfPlayer,
        oppPlayer: baseEnv.view.players.B,
        legalActions: retreatActions,
        isMyTurn: true,
        mode: { kind: "retreat", selectedDiscard: [] },
        selected: null,
        activePrompt: null,
        retreatAnalysis,
        retreatActions,
        scriptActions: [],
        scriptChoiceCount: 0,
        validHandTargetCount: 0,
        allocations: [],
        evolveBenchSelected: [],
        overflowBenchSelected: [],
        transferSourceSlot: null,
        transferTargetSlot: null,
        transferHoverSlot: null,
        spotlight: null,
        askAttack: false,
        otherSeatPending: false,
        commandPending: false,
        scale: 1,
        onSetMode: () => {},
        onCancelMode: () => {},
        onFireAction: () => {},
        onRequestConfirmAttack: () => {},
        onSubmitDecision: () => {},
        onToggleRetreatDiscard: () => {},
        onStartRetreat: () => {},
        onResetAllocations: () => {},
        onResetOverflowBench: () => {},
        onOpenMobileInspector: () => {},
        onSwitchSeat: () => {},
        onZoomCard: () => {},
        onInspectFieldEntity: () => {},
      }),
    );
    expect(overlayHtml).toContain("2能");
    expect(overlayHtml).not.toContain(">×2<");
  });

  test("R2: Coin flip FX, copied attack log formatting, and solo mirror ResultScreen/PracticeStats", () => {
    const baseEnv = buildBattleViewEnvelope(
      opening({
        ...example(),
        content: pool.content,
        decks: {
          A: ["cn:17534", ...Array<string>(59).fill("cn:21850")],
          B: ["cn:17534", ...Array<string>(59).fill("cn:21850")],
        },
      }),
      { role: "player", seat: "A" },
      "solo_mirror",
      () => "test",
    );
    const fx = extractIncrementalBattleFx({
      newEvents: [{ type: "coinFlipped", seat: "A", flips: [true], print: "cn:21090" }],
      seat: "A",
      envelope: baseEnv,
      catalog: pool.catalog,
      prevDamageMap: null,
      nextDamageMap: new Map(),
      sameSeat: true,
      seqKey: "1-1",
    });
    expect(fx.coinFlip).toMatchObject({ seat: "A", flips: [true] });
    expect(fx.coinFlip?.card?.printId).toBe("cn:21090");

    const seatLabel = (s: "A" | "B") =>
      formatMatchSeatLabel(s, "试牌员", "试牌员", {
        mode: "solo_mirror",
        deckAName: "洛奇亚",
        deckBName: "汇流梦幻",
      });
    expect(seatLabel("A")).toBe("A·洛奇亚");
    expect(seatLabel("B")).toBe("B·汇流梦幻");

    const cardName = (id: string) => pool.catalog[id]?.name ?? `#${id}`;
    const attackName = (id: string) => {
      for (const c of Object.values(pool.catalog)) {
        const found = c.attacksSummary.find((a) => a.id === id);
        if (found) return found.name;
      }
      return id;
    };
    const coinText = describeProjectedEvent(
      { type: "coinFlipped", seat: "B", flips: [false], print: "cn:21090" },
      seatLabel,
      cardName,
      attackName,
    );
    expect(coinText).toContain("B·汇流梦幻");
    expect(coinText).toContain(pool.catalog["cn:21090"]!.name);
    expect(coinText).toContain("反面");

    const atk = pool.catalog["cn:17606"]!.attacksSummary[0]!;
    const copiedText = describeProjectedEvent(
      { type: "attackCopied", seat: "B", attack: atk.id, print: "cn:17606" },
      seatLabel,
      cardName,
      attackName,
    );
    expect(copiedText).toContain("B·汇流梦幻");
    expect(copiedText).toContain(pool.catalog["cn:17606"]!.name);
    expect(copiedText).toContain(atk.name);
    expect(copiedText).not.toContain(atk.id);

    const replayHighlights = formatReplayTimelineHighlights(
      [
        {
          turn: 4,
          seat: "A",
          events: [{ type: "attack", seat: "A", attack: atk.id, print: "cn:17606" }],
        },
      ],
      "试牌员",
      "试牌员",
      pool.catalog,
      { mode: "solo_mirror", deckAName: "洛奇亚", deckBName: "汇流梦幻" },
    );
    expect(replayHighlights[0]).toMatchObject({ turn: 4, actor: "A·洛奇亚" });
    expect(replayHighlights[0]!.summary).toContain(atk.name);
    expect(replayHighlights[0]!.summary).not.toContain(atk.id);

    const mirrorRecord: MatchHistoryRecord = {
      id: "m-solo-1",
      dateLabel: "刚刚",
      mode: "solo_mirror",
      format: "standard",
      myDeckName: "洛奇亚",
      opponentName: "试牌员",
      opponentDeckName: "汇流梦幻",
      result: "loss",
      winnerSeat: "B",
      prizeScore: { A: 0, B: 2 },
      stats: { totalDamage: 240, knockouts: 1, supportersPlayed: 2, evolutions: 2 },
      keyCardPrintIds: ["cn:17606"],
      faces: pool.catalog,
      turnHighlights: replayHighlights,
    };
    const statsHtml = renderToStaticMarkup(
      createElement(PracticeStats, {
        history: [mirrorRecord],
        decks: [
          {
            id: "d1",
            revision: 1,
            name: "洛奇亚",
            format: "standard",
            accentHex: "#2F80ED",
            cards: [],
            updatedAt: "刚刚",
          },
          {
            id: "d2",
            revision: 1,
            name: "汇流梦幻",
            format: "standard",
            accentHex: "#9B59B6",
            cards: [],
            updatedAt: "刚刚",
          },
        ],
      }),
    );
    expect(statsHtml).toContain('data-testid="practice-win-rate">—</b>');
    expect(statsHtml).toContain("100%");
    expect(statsHtml).toContain("0%");

    const soloPresentation = resolveResultPresentation({
      lastResult: {
        matchId: "m-solo-1",
        winner: "B",
        prizeScore: { A: 0, B: 2 },
        stats: mirrorRecord.stats,
        keyCardPrintIds: ["cn:17606"],
        timeline: [],
      },
      lastResultRole: "B",
      lastResultMeta: {
        matchId: "m-solo-1",
        mode: "solo_mirror",
        seatAName: "试牌员",
        seatBName: "试牌员",
        deckAName: "洛奇亚",
        deckBName: "汇流梦幻",
      },
      activeMatch: null,
    });
    expect(soloPresentation).toMatchObject({
      isSoloMirror: true,
      title: "席位 B · 汇流梦幻 胜出",
      modePill: "双边试牌",
      seatNames: ["A · 洛奇亚", "B · 汇流梦幻"],
      scoreDisplay: "0 - 2",
      outcome: "win",
    });

    const pvpSeatBPresentation = resolveResultPresentation({
      lastResult: {
        matchId: "m-pvp-1",
        winner: "B",
        prizeScore: { A: 2, B: 6 },
        stats: mirrorRecord.stats,
        keyCardPrintIds: ["cn:17606"],
        timeline: [],
      },
      lastResultRole: "B",
      lastResultMeta: {
        matchId: "m-pvp-1",
        mode: "online_matchmaking",
        seatAName: "小智",
        seatBName: "小茂",
        deckAName: "洛奇亚",
        deckBName: "汇流梦幻",
      },
      activeMatch: null,
    });
    expect(pvpSeatBPresentation).toMatchObject({
      isSoloMirror: false,
      title: "切磋胜出",
      modePill: "对局结算",
      seatNames: ["小茂", "小智"],
      scoreDisplay: "6 - 2",
      outcome: "win",
    });
  });
});
