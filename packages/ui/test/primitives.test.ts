import { createElement, createRef, type ReactNode } from "react";
import type * as ReactDom from "react-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const { createPortalSpy } = vi.hoisted(() => ({
  createPortalSpy: vi.fn((children: ReactNode, _container: Element | DocumentFragment) => children),
}));

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof ReactDom>();
  return {
    ...actual,
    createPortal: createPortalSpy,
  };
});

import {
  Button,
  ConfirmDialog,
  DecisionActions,
  ModalDialog,
  type ButtonIntent,
  type ButtonSize,
  type ModalSize,
} from "../src/index.js";

const EMOJI_RE =
  /(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]|\uFE0F)/gu;

function expectNoEmoji(markup: string): void {
  expect(markup.match(EMOJI_RE)).toBeNull();
}

const originalDocument = globalThis.document;

afterEach(() => {
  createPortalSpy.mockClear();
  if (originalDocument === undefined) {
    Reflect.deleteProperty(globalThis, "document");
  } else {
    Object.defineProperty(globalThis, "document", {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
  }
});

describe("Button", () => {
  it("defaults to type='button', intent='secondary', size='md' and renders all intents & sizes", () => {
    const defaultHtml = renderToStaticMarkup(createElement(Button, null, "默认按钮"));
    expect(defaultHtml).toContain('type="button"');
    expect(defaultHtml).toContain('data-intent="secondary"');
    expect(defaultHtml).toContain('data-size="md"');
    expect(defaultHtml).toContain(">默认按钮<");
    expectNoEmoji(defaultHtml);

    const intents: readonly ButtonIntent[] = ["primary", "secondary", "ghost", "danger"];
    const sizes: readonly ButtonSize[] = ["sm", "md"];
    const renderedClasses = new Set<string>();

    for (const intent of intents) {
      for (const size of sizes) {
        const html = renderToStaticMarkup(
          createElement(Button, { intent, size, fullWidth: true }, `${intent}-${size}`),
        );
        expect(html).toContain(`data-intent="${intent}"`);
        expect(html).toContain(`data-size="${size}"`);
        const classMatch = /class="([^"]+)"/.exec(html);
        expect(classMatch?.[1]).toBeTruthy();
        renderedClasses.add(classMatch![1]!);
        expectNoEmoji(html);
      }
    }

    expect(renderedClasses.size).toBe(intents.length * sizes.length);
  });

  it("preserves native button props, custom className merging, and ref forwarding", () => {
    const ref = createRef<HTMLButtonElement>();
    const html = renderToStaticMarkup(
      createElement(
        Button,
        {
          ref,
          intent: "danger",
          size: "sm",
          type: "submit",
          disabled: true,
          className: "custom-cta",
          "data-testid": "submit-danger",
          "aria-label": "确认投降",
        },
        "投降",
      ),
    );

    expect(html).toContain('type="submit"');
    expect(html).toContain("disabled");
    expect(html).toContain('data-testid="submit-danger"');
    expect(html).toContain('aria-label="确认投降"');
    expect(html).toContain('data-intent="danger"');
    expect(html).toContain("custom-cta");
    expectNoEmoji(html);
  });
});

describe("ModalDialog", () => {
  it("returns empty markup when open is false", () => {
    const html = renderToStaticMarkup(
      createElement(ModalDialog, {
        open: false,
        ariaLabel: "已关闭对话框",
        children: createElement("div", null, "隐藏内容"),
      }),
    );
    expect(html).toBe("");
    expect(createPortalSpy).not.toHaveBeenCalled();
  });

  it("renders accessible dialog shell across sizes, scrim tones, header, footer, and custom classes", () => {
    const sizes: readonly ModalSize[] = ["sm", "md", "lg"];
    for (const size of sizes) {
      const html = renderToStaticMarkup(
        createElement(ModalDialog, {
          ariaLabel: `对话框-${size}`,
          title: "选择效果",
          subtitle: "请确认以下结算选项",
          size,
          scrimTone: size === "lg" ? "light" : "default",
          headerActions: createElement("span", { "data-testid": "peek-slot" }, "看场"),
          footer: createElement("div", { "data-testid": "footer-slot" }, "底部操作"),
          onClose: vi.fn(),
          closeLabel: "关闭面板",
          testId: `modal-${size}`,
          cardClassName: "extra-card",
          scrimClassName: "extra-scrim",
          children: createElement("p", null, "正文内容"),
        }),
      );

      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain(`aria-label="对话框-${size}"`);
      expect(html).toContain(`data-testid="modal-${size}"`);
      expect(html).toContain(`data-modal-size="${size}"`);
      expect(html).toContain(`data-scrim="${size === "lg" ? "light" : "default"}"`);
      expect(html).toContain('tabindex="-1"');
      expect(html).toContain("选择效果");
      expect(html).toContain("请确认以下结算选项");
      expect(html).toContain('data-testid="peek-slot"');
      expect(html).toContain('data-testid="footer-slot"');
      expect(html).toContain('aria-label="关闭面板"');
      expect(html).toContain("<svg");
      expect(html).toContain("extra-card");
      expect(html).toContain("extra-scrim");
      expectNoEmoji(html);
    }
  });

  it("omits close button when onClose is absent or showCloseButton is false", () => {
    const mandatoryHtml = renderToStaticMarkup(
      createElement(ModalDialog, {
        ariaLabel: "强制选择",
        title: "必须选择",
        showCloseButton: true,
        children: createElement("div", null, "内容"),
      }),
    );
    expect(mandatoryHtml).not.toContain('aria-label="关闭"');

    const hiddenCloseHtml = renderToStaticMarkup(
      createElement(ModalDialog, {
        ariaLabel: "无关闭钮弹窗",
        title: "标题",
        onClose: vi.fn(),
        showCloseButton: false,
        children: createElement("div", null, "内容"),
      }),
    );
    expect(hiddenCloseHtml).not.toContain('aria-label="关闭"');
  });

  it("keeps SSR renderToStaticMarkup safe and portals to document.body only when portal=true in browser", () => {
    const ssrPortalHtml = renderToStaticMarkup(
      createElement(ModalDialog, {
        ariaLabel: "SSR弹窗",
        portal: true,
        testId: "ssr-portal-modal",
        children: createElement("div", null, "服务端安全渲染"),
      }),
    );
    expect(ssrPortalHtml).toContain('data-testid="ssr-portal-modal"');
    expect(ssrPortalHtml).toContain("服务端安全渲染");
    expect(createPortalSpy).not.toHaveBeenCalled();

    const fakeBody = { nodeName: "BODY" } as unknown as HTMLElement;
    Object.defineProperty(globalThis, "document", {
      value: { body: fakeBody },
      configurable: true,
      writable: true,
    });

    const inlineBrowserHtml = renderToStaticMarkup(
      createElement(ModalDialog, {
        ariaLabel: "内联弹窗",
        portal: false,
        children: createElement("div", null, "原地渲染"),
      }),
    );
    expect(inlineBrowserHtml).toContain("原地渲染");
    expect(createPortalSpy).not.toHaveBeenCalled();

    const portaledHtml = renderToStaticMarkup(
      createElement(ModalDialog, {
        ariaLabel: "Portal弹窗",
        portal: true,
        testId: "portal-modal",
        children: createElement("div", null, "挂到body"),
      }),
    );
    expect(createPortalSpy).toHaveBeenCalledTimes(1);
    expect(createPortalSpy.mock.calls[0]?.[1]).toBe(fakeBody);
    expect(portaledHtml).toContain('data-testid="portal-modal"');
    expect(portaledHtml).toContain("挂到body");
  });
});

describe("ConfirmDialog", () => {
  it("renders default tone with ghost cancel and primary confirm on sm dialog", () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        title: "确认使用招式？",
        description: "将发动「燃烧黑暗」并结束当前回合。",
        confirmLabel: "使用招式",
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
        confirmTestId: "confirm-attack",
        cancelTestId: "cancel-attack",
        testId: "attack-confirm-dialog",
        confirmDisabled: true,
      }),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-label="确认使用招式？"');
    expect(html).toContain('data-testid="attack-confirm-dialog"');
    expect(html).toContain('data-modal-size="sm"');
    expect(html).toContain('data-confirm-tone="default"');
    expect(html).toContain("将发动「燃烧黑暗」并结束当前回合。");
    expect(html).toMatch(/data-intent="ghost"[^>]*data-testid="cancel-attack"[^>]*>取消</);
    expect(html).toMatch(
      /data-intent="primary"[^>]*disabled=""[^>]*data-testid="confirm-attack"[^>]*>使用招式</,
    );
    expectNoEmoji(html);
  });

  it("renders danger tone with secondary safe cancel and coral danger confirm (never primary)", () => {
    const html = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        title: "确认投降？",
        description: "投降后将立即结束本局对战并判负。",
        confirmLabel: "确认投降",
        cancelLabel: "继续对战",
        tone: "danger",
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
        confirmTestId: "confirm-concede",
        cancelTestId: "cancel-concede",
        testId: "concede-dialog",
      }),
    );

    expect(html).toContain('data-confirm-tone="danger"');
    expect(html).toContain("<svg");
    expect(html).toMatch(/data-intent="secondary"[^>]*data-testid="cancel-concede"[^>]*>继续对战</);
    expect(html).toMatch(/data-intent="danger"[^>]*data-testid="confirm-concede"[^>]*>确认投降</);
    expect(html).not.toContain('data-intent="primary"');
    expectNoEmoji(html);
  });

  it("returns empty markup when open=false and supports description-less compact layout", () => {
    const closed = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        open: false,
        title: "确认",
        confirmLabel: "确定",
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      }),
    );
    expect(closed).toBe("");

    const compact = renderToStaticMarkup(
      createElement(ConfirmDialog, {
        title: "确认结束回合？",
        confirmLabel: "结束回合",
        onConfirm: vi.fn(),
        onCancel: vi.fn(),
      }),
    );
    expect(compact).toContain("确认结束回合？");
    expect(compact).toContain("结束回合");
    expect(compact).toContain("取消");
    expectNoEmoji(compact);
  });
});

describe("DecisionActions", () => {
  it("renders confirm mode (default tone) with primary first and subdued ghost secondary", () => {
    const html = renderToStaticMarkup(
      createElement(DecisionActions, {
        mode: "confirm",
        testId: "decision-confirm-default",
        primary: {
          label: "发动特性抽牌",
          hint: "从牌库抽 2 张卡",
          onClick: vi.fn(),
          testId: "act-primary",
        },
        secondary: {
          label: "跳过",
          hint: "不发动本次效果",
          onClick: vi.fn(),
          testId: "act-secondary",
        },
      }),
    );

    expect(html).toContain('data-decision-mode="confirm"');
    expect(html).toContain('data-decision-tone="default"');
    expect(html).toContain('data-decision-orientation="stack"');
    expect(html).toContain('data-testid="decision-confirm-default"');
    expect(html).toContain('data-action-intent="primary"');
    expect(html).toContain('data-action-intent="ghost"');
    expect(html).toContain("从牌库抽 2 张卡");
    expect(html).toContain("不发动本次效果");

    const primaryPos = html.indexOf('data-testid="act-primary"');
    const secondaryPos = html.indexOf('data-testid="act-secondary"');
    expect(primaryPos).toBeGreaterThan(-1);
    expect(secondaryPos).toBeGreaterThan(primaryPos);
    expectNoEmoji(html);
  });

  it("renders confirm mode (danger tone) with safe secondary FIRST and danger primary SECOND", () => {
    const html = renderToStaticMarkup(
      createElement(DecisionActions, {
        mode: "confirm",
        tone: "danger",
        orientation: "row",
        testId: "decision-confirm-danger",
        primary: {
          label: "弃置全部手牌",
          hint: "此操作不可撤回",
          onClick: vi.fn(),
          testId: "act-danger",
        },
        secondary: {
          label: "保留手牌",
          onClick: vi.fn(),
          testId: "act-safe",
        },
      }),
    );

    expect(html).toContain('data-decision-mode="confirm"');
    expect(html).toContain('data-decision-tone="danger"');
    expect(html).toContain('data-decision-orientation="row"');
    expect(html).toContain('data-action-intent="secondary"');
    expect(html).toContain('data-action-intent="danger"');
    expect(html).not.toContain('data-action-intent="primary"');

    const safePos = html.indexOf('data-testid="act-safe"');
    const dangerPos = html.indexOf('data-testid="act-danger"');
    expect(safePos).toBeGreaterThan(-1);
    expect(dangerPos).toBeGreaterThan(safePos);
    expectNoEmoji(html);
  });

  it("renders symmetric mode in both column and grid layouts with equal secondary weight", () => {
    const colHtml = renderToStaticMarkup(
      createElement(DecisionActions, {
        mode: "symmetric",
        testId: "decision-sym-col",
        options: [
          {
            key: "a",
            label: "选择火焰旋涡",
            hint: "180 伤害 · 丢弃 2 能量",
            onClick: vi.fn(),
            testId: "opt-a",
          },
          {
            key: "b",
            label: "选择炽焰强袭",
            onClick: vi.fn(),
            disabled: true,
            testId: "opt-b",
          },
        ],
      }),
    );

    expect(colHtml).toContain('data-decision-mode="symmetric"');
    expect(colHtml).toContain('data-decision-layout="column"');
    expect(colHtml.match(/data-action-intent="secondary"/g)).toHaveLength(2);
    expect(colHtml).toContain("180 伤害 · 丢弃 2 能量");
    expect(colHtml).toMatch(/disabled=""[^>]*data-testid="opt-b"/);
    expectNoEmoji(colHtml);

    const gridHtml = renderToStaticMarkup(
      createElement(DecisionActions, {
        mode: "symmetric",
        layout: "grid",
        testId: "decision-sym-grid",
        options: [
          { key: "rock", label: "石头", onClick: vi.fn(), testId: "rps-rock" },
          { key: "paper", label: "布", onClick: vi.fn(), testId: "rps-paper" },
          { key: "scissors", label: "剪刀", onClick: vi.fn(), testId: "rps-scissors" },
        ],
      }),
    );

    expect(gridHtml).toContain('data-decision-mode="symmetric"');
    expect(gridHtml).toContain('data-decision-layout="grid"');
    expect(gridHtml.match(/data-action-intent="secondary"/g)).toHaveLength(3);
    expect(gridHtml).toContain("石头");
    expect(gridHtml).toContain("布");
    expect(gridHtml).toContain("剪刀");
    expectNoEmoji(gridHtml);
  });
});
