import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import {
  advanceMatch,
  type Action,
  type MatchState,
  type PlayerPrompt,
} from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { command, example, opening } from "../../../packages/test-utils/src/index.js";
import { BattlePromptModals } from "../src/components/BattlePromptModals";
import { BattleFieldCard } from "../src/components/battle/BattleFieldCard";
import { BattleInspectorPanel } from "../src/components/battle/BattleInspectorPanel";
import {
  PlayerLockBadge,
  SoloMirrorBar,
  TurnQuotaStrip,
} from "../src/components/battle/BattleTurnHud";
import {
  analyzeRetreatState,
  countDiscardBasicPsychic,
  describeBoardPromptTitle,
  findEmbraceSourceSlots,
  getAbilityReadySlots,
  getPlayableHandRefs,
  getTurnQuotaItems,
  getValidFieldTargetsForHand,
  isBoardDirectPrompt,
} from "../src/components/battle/battleTypes";

const pool = readPackage(
  readFileSync(new URL("../../../content/packages/cn-standard-7.2-c.json", import.meta.url)),
  (bytes) => createHash("sha256").update(bytes).digest("hex"),
);

vi.mock("../src/services/battleSession", () => ({
  useBattleSession: () => ({ catalog: pool.catalog, setZoomCard: () => {} }),
}));

function buildState(deckA: number[], deckB: number[]): MatchState {
  const pad = (cards: number[]) => [
    ...cards,
    ...Array<number>(Math.max(0, 60 - cards.length)).fill(21850),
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
      print: 12713, // 沙奈朵ex (retreat 2)
      hp: 310,
      maxHp: 310,
      retreatCost: 2,
      energyUnits: [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [5], [5]],
      attachmentEnergyUnits: [2, 1, 1, 0],
      statuses: [],
      roles: ["special_energy", "basic_energy", "basic_energy", "pokemon_tool"],
      forms: [[13951], [12791], [12713]],
      attachments: [20668, 21850, 21850, 21090],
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
    const state = buildState([12875, 13951], [17534]);
    const env = envFor(state, "A");
    const mockSelfPlayer = {
      ...env.view.players.A,
      active: {
        print: 12875, // 飘飘球 (target, NOT source)
        hp: 70,
        maxHp: 70,
        retreatCost: 1,
        energyUnits: [],
        attachmentEnergyUnits: [],
        statuses: [],
        conditions: { poison: null, burn: null, exclusive: null },
        cannotAttack: false,
        cannotRetreat: false,
        weaknessOverride: null,
        roles: [],
        forms: [[12875]],
        attachments: [],
      },
      bench: [
        {
          print: 12713, // 沙奈朵ex (source!)
          hp: 310,
          maxHp: 310,
          retreatCost: 2,
          energyUnits: [],
          attachmentEnergyUnits: [],
          statuses: [],
          conditions: { poison: null, burn: null, exclusive: null },
          cannotAttack: false,
          cannotRetreat: false,
          weaknessOverride: null,
          roles: [],
          forms: [[13951], [12713]],
          attachments: [],
        },
      ],
      discard: [21850, 16129, 21851, 21958], // 2 basic psychic + 1 dark + 1 luminous
    };
    const embraceLegal: Action[] = [
      { kind: "embrace", index: 0, target: 0 },
      { kind: "embrace", index: 1, target: 0 },
      { kind: "embrace", index: 0, target: 1 },
      { kind: "embrace", index: 1, target: 1 },
    ];

    expect(findEmbraceSourceSlots(mockSelfPlayer, pool.catalog)).toEqual([1]);
    expect(countDiscardBasicPsychic(mockSelfPlayer, pool.catalog)).toBe(2);
    const ready = getAbilityReadySlots(embraceLegal, mockSelfPlayer, pool.catalog);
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
    const state = buildState([17534, 21850], [17534]);
    const env = envFor(state, "A");
    const handEnergy = env.view.players.A.hand!.find((h) => h.print === 21850)!;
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
    const state = buildState([17534], [17534]);
    const env = envFor(state, "A");
    const boardPrompts: {
      prompt: PlayerPrompt;
      meta?: {
        sourcePrint?: number;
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
        meta: { sourcePrint: 9432, targetSeat: "B", reason: "switch_opponent" },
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
        meta: { sourcePrint: 17606 },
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
    const state = buildState([20703], [17534]); // 梦幻ex vs 多龙梅西亚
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
            active: { ...oppBase, print: 17606, hp: 320, maxHp: 320 }, // 多龙巴鲁托ex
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

    const lookTopPrompt: PlayerPrompt = {
      seat: "A",
      generation: 2,
      kind: "select_cards",
      zone: "deck",
      filterDesc: "look_top",
      candidates: [
        { searchRef: "deck-A-2-0-0", print: 21846 },
        { searchRef: "deck-A-2-0-1", print: 9432 },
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
          view: { ...env.view, promptMeta: { sourcePrint: 17535 } },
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
    const state = buildState([17534], [20189]);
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
          attachments: [21090, 21958, 20668],
          roles: ["pokemon_tool", "special_energy", "special_energy"],
          attachmentEnergyUnits: [0, 1, 2],
          forms: [[17534], [17535], [17606]],
        },
        card: pool.catalog[17606]!,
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
            print: 17606,
            attachments: [21090, 21958, 20668],
            roles: ["pokemon_tool", "special_energy", "special_energy"],
            attachmentEnergyUnits: [0, 1, 2],
            forms: [[17534], [17535], [17606]],
          },
        },
        oppPlayer: env.view.players.B,
        catalog: pool.catalog,
        legalActions: [],
        isMyTurn: true,
        selected: { kind: "field", owner: "self", slot: 0, printId: 17606 },
        hoverPrint: null,
        validFieldTargets: new Map(),
        candyEvolveForSelected: false,
        multiCardTrainerActions: [],
        onFireAction: () => {},
        onOpenCostTray: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(inspHtml).toContain("inspector-tool-21090"); // 勇气护符
    expect(inspHtml).toContain("inspector-energy-21958"); // 夜光能量
    expect(inspHtml).toContain("inspector-energy-20668"); // 新冲天能量
    expect(inspHtml).toContain("inspector-form-17534"); // 多龙梅西亚
    expect(inspHtml).toContain("inspector-form-17535"); // 多龙奇

    // Jellicent ex (22831) item + tool lock projected on opponent player
    const lockHtml = renderToStaticMarkup(
      createElement(PlayerLockBadge, { locks: { items: true, tools: true }, side: "self" }),
    );
    expect(lockHtml).toContain("lock-badge-tools-self");
    expect(lockHtml).toContain("封物品+道具");
  });

  test("P2-12: Turn quota strip accurately distinguishes unused vs used quotas and SoloMirrorBar renders seat switcher + auto-switch", () => {
    const s0 = buildState([17534, 21850], [17534]);
    const e0 = envFor(s0, "A");
    const qBefore = getTurnQuotaItems(e0.view.players.A, e0.view, "A", true, false);
    expect(qBefore.find((x) => x.id === "attach")?.status).toBe("available");
    expect(qBefore.find((x) => x.id === "supporter")?.status).toBe("blocked"); // Turn 1 first player
    expect(qBefore.find((x) => x.id === "retreat")?.status).toBe("available");
    expect(qBefore.find((x) => x.id === "play_stadium")?.status).toBe("available");
    expect(qBefore.find((x) => x.id === "use_stadium")?.status).toBe("inactive"); // No stadium in play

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
});
