import { createElement, type ReactNode } from "react";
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

import { AnchoredPopover, computePopoverPosition } from "../src/AnchoredPopover.js";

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

describe("computePopoverPosition", () => {
  it("places below anchor when room is available and matches anchor width by default", () => {
    const pos = computePopoverPosition(
      { top: 100, bottom: 140, left: 120, right: 320, width: 200, height: 40 },
      { width: 260, height: 180 },
      { width: 1280, height: 800 },
    );

    expect(pos.placement).toBe("bottom");
    expect(pos.top).toBe(146);
    expect(pos.left).toBe(120);
    expect(pos.width).toBe(200);
    expect(pos.maxWidth).toBe(1264);
    expect(pos.maxHeight).toBeGreaterThanOrEqual(180);
  });

  it("flips to top when bottom space is insufficient and clamps within mobile safe areas", () => {
    const pos = computePopoverPosition(
      { top: 710, bottom: 754, left: 260, right: 380, width: 120, height: 44 },
      { width: 280, height: 220 },
      { width: 390, height: 844, safeTop: 44, safeBottom: 34, safeLeft: 4, safeRight: 4 },
      { align: "end", matchAnchorWidth: false, viewportPadding: 8, offset: 6 },
    );

    expect(pos.placement).toBe("top");
    expect(pos.width).toBeUndefined();
    expect(pos.left).toBeGreaterThanOrEqual(12);
    expect(pos.left + 280).toBeLessThanOrEqual(390 - 12);
    expect(pos.top).toBeGreaterThanOrEqual(52);
    expect(pos.top + 220).toBeLessThanOrEqual(710 - 6);
  });

  it("flips from preferred top to bottom when top lacks space", () => {
    const pos = computePopoverPosition(
      { top: 32, bottom: 72, left: 40, right: 200, width: 160, height: 40 },
      { width: 220, height: 200 },
      { width: 1280, height: 800 },
      { preferredSide: "top", matchAnchorWidth: false },
    );

    expect(pos.placement).toBe("bottom");
    expect(pos.top).toBe(78);
  });

  it("clamps oversized popovers on narrow mobile viewports and handles zero measured height", () => {
    const clamped = computePopoverPosition(
      { top: 120, bottom: 160, left: 4, right: 386, width: 382, height: 40 },
      { width: 460, height: 200 },
      { width: 390, height: 844 },
      { align: "start", matchAnchorWidth: false, viewportPadding: 10 },
    );
    expect(clamped.left).toBe(10);
    expect(clamped.maxWidth).toBe(370);

    const unmeasured = computePopoverPosition(
      { top: 700, bottom: 740, left: 40, right: 200, width: 160, height: 40 },
      { width: 0, height: 0 },
      { width: 390, height: 844 },
    );
    expect(unmeasured.placement).toBe("top");
  });

  it("respects minWidth for narrow triggers while clamping to viewport width", () => {
    const desktop = computePopoverPosition(
      { top: 100, bottom: 136, left: 1080, right: 1180, width: 100, height: 36 },
      { width: 100, height: 220 },
      { width: 1280, height: 800 },
      { align: "end", matchAnchorWidth: true, minWidth: 320, viewportPadding: 8 },
    );
    expect(desktop.width).toBe(320);
    expect(desktop.left).toBe(860);

    const wideTrigger = computePopoverPosition(
      { top: 100, bottom: 144, left: 40, right: 440, width: 400, height: 44 },
      { width: 400, height: 220 },
      { width: 1280, height: 800 },
      { align: "start", matchAnchorWidth: true, minWidth: 320, viewportPadding: 8 },
    );
    expect(wideTrigger.width).toBe(400);

    const narrowMobile = computePopoverPosition(
      { top: 100, bottom: 138, left: 200, right: 308, width: 108, height: 38 },
      { width: 108, height: 220 },
      { width: 320, height: 640 },
      { align: "end", matchAnchorWidth: true, minWidth: 320, viewportPadding: 8 },
    );
    expect(narrowMobile.width).toBe(304);
    expect(narrowMobile.left).toBe(8);
  });
});

describe("AnchoredPopover portal contract", () => {
  it("returns empty markup without invoking createPortal when closed or when document is absent", () => {
    const anchorRef = { current: null };

    const closedHtml = renderToStaticMarkup(
      createElement(AnchoredPopover, {
        open: false,
        anchorRef,
        onClose: vi.fn(),
        ariaLabel: "筛选面板",
        children: createElement("div", null, "隐藏内容"),
      }),
    );
    expect(closedHtml).toBe("");
    expect(createPortalSpy).not.toHaveBeenCalled();

    const ssrHtml = renderToStaticMarkup(
      createElement(AnchoredPopover, {
        open: true,
        anchorRef,
        onClose: vi.fn(),
        ariaLabel: "筛选面板",
        children: createElement("div", null, "SSR安全降级"),
      }),
    );
    expect(ssrHtml).toBe("");
    expect(createPortalSpy).not.toHaveBeenCalled();
  });

  it("portals into document.body with fixed positioning, semantic z-index, ARIA, and optional backdrop", () => {
    const fakeBody = { nodeName: "BODY" } as unknown as HTMLElement;
    Object.defineProperty(globalThis, "document", {
      value: { body: fakeBody },
      configurable: true,
      writable: true,
    });

    const anchorRef = { current: null };
    const html = renderToStaticMarkup(
      createElement(AnchoredPopover, {
        open: true,
        anchorRef,
        onClose: vi.fn(),
        ariaLabel: "赛制筛选菜单",
        role: "menu",
        "data-testid": "format-menu-popover",
        zIndex: "var(--z-popover)",
        backdrop: true,
        className: "custom-popover",
        preferredSide: "top",
        children: createElement("div", { "data-testid": "popover-body" }, "标准赛制"),
      }),
    );

    expect(createPortalSpy).toHaveBeenCalledTimes(1);
    expect(createPortalSpy.mock.calls[0]?.[1]).toBe(fakeBody);

    expect(html).toContain('class="opd-popover-backdrop"');
    expect(html).toContain('class="opd-popover custom-popover"');
    expect(html).toContain('role="menu"');
    expect(html).toContain('aria-label="赛制筛选菜单"');
    expect(html).toContain('data-testid="format-menu-popover"');
    expect(html).toContain('data-placement="top"');
    expect(html).toContain("position:fixed");
    expect(html).toContain("z-index:var(--z-popover)");
    expect(html).toContain('data-testid="popover-body">标准赛制<');
  });
});
