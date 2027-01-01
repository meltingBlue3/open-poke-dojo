import "./catalog-fixture";
import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { parseRoomCodeFromSearch, pathToRoute, routeToPath } from "../src/hooks/useAppRouting";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { ISSUES_URL, REPO_URL } from "../src/components/shell/AboutModal";

const WEB_ROOT = path.resolve(import.meta.dirname, "..");

describe("URL routing helpers, SEO metadata, and ErrorBoundary", () => {
  it("maps all application routes to clean paths and parses valid room deep links", () => {
    expect(routeToPath("home")).toBe("/home");
    expect(routeToPath("play")).toBe("/play");
    expect(routeToPath("gallery")).toBe("/gallery");
    expect(pathToRoute("/decks/")).toBe("decks");
    expect(pathToRoute("/friends")).toBe("friends");
    expect(pathToRoute("/")).toBeNull();
    expect(pathToRoute("/unknown")).toBeNull();

    expect(parseRoomCodeFromSearch("?room=482-915")).toBe("482-915");
    expect(parseRoomCodeFromSearch("?foo=1&room=001-999")).toBe("001-999");
    expect(parseRoomCodeFromSearch("?room=invalid")).toBeNull();
    expect(parseRoomCodeFromSearch("")).toBeNull();
  });

  it("includes SEO description, Open Graph, Twitter Card tags, and robots.txt", () => {
    const html = fs.readFileSync(path.join(WEB_ROOT, "index.html"), "utf8");
    expect(html).toContain('name="description"');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('name="twitter:card"');

    const robots = fs.readFileSync(path.join(WEB_ROOT, "public/robots.txt"), "utf8");
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Disallow: /socket.io/");
  });

  it("exposes GitHub repository links and renders ErrorBoundary fallback cleanly", () => {
    expect(REPO_URL).toBe("https://github.com/meltingBlue3/open-poke-dojo");
    expect(ISSUES_URL).toBe("https://github.com/meltingBlue3/open-poke-dojo/issues");

    const okMarkup = renderToStaticMarkup(
      createElement(ErrorBoundary, null, createElement("span", null, "ok")),
    );
    expect(okMarkup).toContain("ok");

    const boundary = new ErrorBoundary({
      children: null,
      onResetToHome: () => {},
    });
    boundary.state = ErrorBoundary.getDerivedStateFromError();
    const fallbackMarkup = renderToStaticMarkup(boundary.render() as React.ReactElement);
    expect(fallbackMarkup).toContain("页面遇到意外错误");
    expect(fallbackMarkup).toContain("刷新页面");
    expect(fallbackMarkup).toContain("返回主页");
    expect(fallbackMarkup).toContain(ISSUES_URL);
    expect(fallbackMarkup).toContain('data-testid="error-boundary-build-meta"');
  });
});
