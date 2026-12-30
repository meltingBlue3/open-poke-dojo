import "./catalog-fixture";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { example, opening } from "../../../packages/test-utils/src/index.js";
import { BattleRightSidebar, BattlePiles } from "../src/components/battle/BattleBoardZones";
import { TurnQuotaStrip } from "../src/components/battle/BattleTurnHud";
import { HandDiscardTray } from "../src/components/battle/prompts/HandDiscardTray";
import { fieldContextPosition } from "../src/components/battle/overlays/fieldContextPosition";
import { PreMatchStepBar } from "../src/components/prematch/PreMatchStepBar";
import type { PreMatchModel } from "../src/components/prematch/usePreMatchState";

const pool = readPackage(
  readFileSync(new URL("../../../content/packages/cn-standard-7.2-c.json", import.meta.url)),
  (bytes) => createHash("sha256").update(bytes).digest("hex"),
).profiles.standard!;

function sampleEnvelope() {
  const pad = (cards: string[]) => [
    ...cards,
    ...Array<string>(Math.max(0, 60 - cards.length)).fill("cn:21850"),
  ];
  const state = opening({
    ...example(),
    content: pool.content,
    decks: { A: pad(["cn:17534", "cn:21850"]), B: pad(["cn:17534", "cn:21850"]) },
  });
  return buildBattleViewEnvelope(state, { role: "player", seat: "A" }, "solo_mirror", () => "tok");
}

describe("UI-03 Battle Board & PreMatch Redesign", () => {
  test("TurnQuotaStrip renders SVG micro-icons and hover tooltips on Desktop and buttons on Touch", () => {
    const env = sampleEnvelope();
    const desktopHtml = renderToStaticMarkup(
      createElement(TurnQuotaStrip, {
        selfPlayer: env.view.players.A,
        view: env.view,
        seat: "A",
        isMyTurn: true,
        isMobile: false,
      }),
    );
    expect(desktopHtml).toContain("<svg");
    expect(desktopHtml).toContain("data-tooltip=");
    expect(desktopHtml).toContain("quota-state-dot");
    expect(desktopHtml).not.toContain("<button");

    const touchHtml = renderToStaticMarkup(
      createElement(TurnQuotaStrip, {
        selfPlayer: env.view.players.A,
        view: env.view,
        seat: "A",
        isMyTurn: true,
        isMobile: true,
        isTouchInput: true,
      }),
    );
    expect(touchHtml).toContain("<svg");
    expect(touchHtml).toMatch(/<button[^>]*data-testid="quota-attach"/);
  });

  test("BattlePiles marks empty vs populated Lost Zone via data-empty attribute", () => {
    const env = sampleEnvelope();
    const emptyHtml = renderToStaticMarkup(
      createElement(BattlePiles, {
        opponent: false,
        player: { ...env.view.players.A, lostZone: [] },
        name: "A",
        pileW: 72,
        backId: "classic-blue",
        catalog: pool.catalog,
        onOpenZoneModal: () => {},
      }),
    );
    expect(emptyHtml).toContain('data-empty="true"');
    expect(emptyHtml).toContain("放逐 0");

    const populatedHtml = renderToStaticMarkup(
      createElement(BattlePiles, {
        opponent: false,
        player: { ...env.view.players.A, lostZone: ["cn:17534", "cn:21850"] },
        name: "A",
        pileW: 72,
        backId: "classic-blue",
        catalog: pool.catalog,
        onOpenZoneModal: () => {},
      }),
    );
    expect(populatedHtml).toContain('data-empty="false"');
    expect(populatedHtml).toContain("放逐 2");
  });

  test("BattleRightSidebar exposes log expand toggle alongside persistent battle log", () => {
    const html = renderToStaticMarkup(
      createElement(BattleRightSidebar, {
        sidebarWidth: 320,
        isSpectator: false,
        controls: createElement("div"),
        soloBar: null,
        playersEl: createElement("div"),
        quotaStrip: createElement("div"),
        inspectorEl: createElement("div"),
        logs: [{ id: "1", turn: 1, seat: "A", text: "测试日志" }],
        logFilter: "全部",
        catalog: pool.catalog,
        onChangeLogFilter: () => {},
        onRequestConcede: () => {},
        onCollapseSidebar: () => {},
        onZoomCard: () => {},
      }),
    );
    expect(html).toContain('data-testid="toggle-log-expand-btn"');
    expect(html).toContain("测试日志");
  });

  test("HandDiscardTray renders dedicated non-wrapping selected count pill", () => {
    const env = sampleEnvelope();
    const hand = env.view.players.A.hand ?? [];
    const html = renderToStaticMarkup(
      createElement(HandDiscardTray, {
        prompt: {
          seat: "A",
          generation: 1,
          kind: "select_cards",
          zone: "hand",
          filterDesc: "discard_cost",
          options: hand.map((h) => h.ref),
          min: 2,
          max: 2,
          exact: 2,
        },
        sourceName: "高级球",
        selfPlayer: env.view.players.A,
        catalog: pool.catalog,
        isMobile: true,
        dialogRef: { current: null },
        selectedStrings: hand.slice(0, 2).map((h) => h.ref),
        maxAllowed: 2,
        validCount: true,
        peekButton: null,
        onToggleRef: () => {},
        onSubmitDecision: () => {},
      }),
    );
    expect(html).toContain('data-testid="hand-tray-count-pill"');
    expect(html).toContain("已选 2 / 2");
    expect(html).toContain("is-ready");
  });

  test("fieldContextPosition places desktop bench popover between Active bottom and Hand top", () => {
    const pos = fieldContextPosition(
      {
        context: {
          left: 247,
          right: 329,
          top: 528,
          bottom: 642,
          cx: 288,
          cy: 585,
          matW: 960,
          matH: 800,
        },
        multi: null,
        from: null,
        to: null,
      },
      1,
      false,
    );
    expect(pos).toBeDefined();
    expect(pos!.width).toBe(228);
    expect(pos!.top).toBeGreaterThanOrEqual(518);
    expect(pos!.top).toBeLessThanOrEqual(524);
  });

  test("PreMatchStepBar highlights the active pre-match stage cleanly", () => {
    const env = sampleEnvelope();
    const model = {
      prompt: { kind: "placement" },
      view: { ...env.view, window: "S4" },
    } as unknown as PreMatchModel;
    const html = renderToStaticMarkup(createElement(PreMatchStepBar, { model }));
    expect(html).toContain('data-testid="prematch-step-bar"');
    expect(html).toContain("猜拳定权");
    expect(html).toContain("先后攻");
    expect(html).toContain("起手布阵");
    expect(html).toContain("重抽补牌");
    expect(html).toContain('aria-current="step"');
  });
});
