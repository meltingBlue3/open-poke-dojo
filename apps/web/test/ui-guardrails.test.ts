import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computePopoverPosition } from "@open-poke-dojo/ui";

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");
const UI_SCAN_ROOTS = [
  path.join(REPO_ROOT, "apps/web/src"),
  path.join(REPO_ROOT, "packages/ui/src"),
];
const EXTRA_UI_FILES = [path.join(REPO_ROOT, "apps/web/index.html")];

const EMOJI_RE =
  /(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]|\uFE0F)/gu;

// Legacy hardcoded magic z-index (>= 5) baseline counts.
// Ratchet policy: counts may stay equal or decrease, never increase;
// unlisted files (all new/refactored UI files) have an implicit limit of 0.
const MAGIC_Z_INDEX_BASELINE: Record<string, number> = {
  "apps/web/src/client.css": 3,
  "apps/web/src/components/AppShell.tsx": 4,
  "apps/web/src/components/ImportDeckModal.tsx": 1,
  "apps/web/src/components/battle/BattleAuxModals.tsx": 2,
  "apps/web/src/components/battle/BattleBoardZones.tsx": 1,
  "apps/web/src/screens/DeckBuilderScreen.tsx": 1,
  "apps/web/src/screens/FriendsScreen.tsx": 1,
  "apps/web/src/screens/HomeScreen.tsx": 1,
  "apps/web/src/screens/PlayLobbyScreen.tsx": 2,
  "apps/web/src/screens/ProfileScreen.tsx": 1,
  "apps/web/src/screens/battle.css": 45,
  "packages/ui/src/CardFace.tsx": 4,
};

function walkFiles(
  dir: string,
  predicate: (file: string) => boolean,
  acc: string[] = [],
): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, acc);
    } else if (predicate(full)) {
      acc.push(full);
    }
  }
  return acc;
}

function toRel(filePath: string): string {
  return path.relative(REPO_ROOT, filePath).replaceAll("\\", "/");
}

function stripComments(source: string, isCss: boolean): string {
  const withoutBlock = source.replace(/\/\*[\s\S]*?\*\//g, "");
  if (isCss) return withoutBlock;
  return withoutBlock.replace(/^\s*\/\/.*$/gm, "");
}

function countMagicZIndex(filePath: string): number[] {
  const isCss = filePath.endsWith(".css");
  const stripped = stripComments(fs.readFileSync(filePath, "utf8"), isCss);
  const values: number[] = [];

  if (isCss) {
    const cssRe = /(?:^|[;{\s])z-index\s*:\s*(-?\d+)\b/gm;
    for (const match of stripped.matchAll(cssRe)) {
      const n = Number(match[1]);
      if (n >= 5) values.push(n);
    }
  } else {
    const tsRe = /\bzIndex\s*:\s*([^,\n}]+)/g;
    for (const match of stripped.matchAll(tsRe)) {
      const expr = match[1] ?? "";
      for (const numMatch of expr.matchAll(/\b(\d+)\b/g)) {
        const n = Number(numMatch[1]);
        if (n >= 5) values.push(n);
      }
    }
  }

  return values;
}

describe("Frontend UI engineering guardrails", () => {
  it("enforces Zero-Emoji across apps/web/src, apps/web/index.html, and packages/ui/src (ADR-0008)", () => {
    const files = [
      ...UI_SCAN_ROOTS.flatMap((dir) => walkFiles(dir, (p) => /\.(ts|tsx|css|html)$/i.test(p))),
      ...EXTRA_UI_FILES.filter((p) => fs.existsSync(p)),
    ].sort();

    expect(files.length).toBeGreaterThan(20);

    const violations: string[] = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      lines.forEach((line, idx) => {
        for (const match of line.matchAll(EMOJI_RE)) {
          const codePoint = match[0].codePointAt(0)?.toString(16).toUpperCase() ?? "?";
          violations.push(
            `${toRel(file)}:${idx + 1}:${(match.index ?? 0) + 1} contains forbidden Emoji U+${codePoint}`,
          );
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("prevents new hardcoded magic z-index (>= 5) debt via per-file baseline ratchet", () => {
    const files = UI_SCAN_ROOTS.flatMap((dir) =>
      walkFiles(dir, (p) => /\.(ts|tsx|css)$/i.test(p)),
    ).sort();

    const regressions: string[] = [];
    for (const file of files) {
      const rel = toRel(file);
      const found = countMagicZIndex(file);
      const allowed = MAGIC_Z_INDEX_BASELINE[rel] ?? 0;
      if (found.length > allowed) {
        regressions.push(
          `${rel}: found ${found.length} magic z-index (>=5) values [${found.join(", ")}], baseline limit is ${allowed}. Use semantic --z-* tokens from packages/ui/src/tokens.css.`,
        );
      }
    }

    expect(regressions).toEqual([]);
  });

  it("ensures shared overlay primitive renders via createPortal and defines semantic z-index tokens", () => {
    const popoverSrc = fs.readFileSync(
      path.join(REPO_ROOT, "packages/ui/src/AnchoredPopover.tsx"),
      "utf8",
    );
    const tokensSrc = fs.readFileSync(path.join(REPO_ROOT, "packages/ui/src/tokens.css"), "utf8");

    expect(popoverSrc).toContain("createPortal");
    for (const token of [
      "--z-board-hud",
      "--z-floating",
      "--z-popover",
      "--z-drawer",
      "--z-dropdown",
      "--z-modal",
      "--z-toast",
      "--z-zoom",
    ]) {
      expect(tokensSrc).toContain(`${token}:`);
    }
  });
});

describe("AnchoredPopover geometry positioning invariants", () => {
  it("places below anchor when bottom space is sufficient", () => {
    const pos = computePopoverPosition(
      { top: 120, bottom: 164, left: 100, right: 420, width: 320, height: 44 },
      { width: 320, height: 220 },
      { width: 1280, height: 800 },
      { align: "start", offset: 4, viewportPadding: 8, matchAnchorWidth: true },
    );

    expect(pos.placement).toBe("bottom");
    expect(pos.top).toBe(168);
    expect(pos.left).toBe(100);
    expect(pos.width).toBe(320);
    expect(pos.top + 220).toBeLessThanOrEqual(800 - 8);
  });

  it("flips upward when bottom space is insufficient and top space is larger", () => {
    const pos = computePopoverPosition(
      { top: 680, bottom: 724, left: 20, right: 370, width: 350, height: 44 },
      { width: 350, height: 260 },
      { width: 390, height: 844, safeTop: 44, safeBottom: 34 },
      { align: "start", offset: 6, viewportPadding: 8, matchAnchorWidth: true },
    );

    expect(pos.placement).toBe("top");
    expect(pos.top).toBe(680 - 6 - 260);
    expect(pos.top).toBeGreaterThanOrEqual(44 + 8);
    expect(pos.left).toBe(20);
  });

  it("clamps horizontally within viewport and mobile safe-area insets when overflowing right or left", () => {
    const nearRight = computePopoverPosition(
      { top: 80, bottom: 120, left: 320, right: 380, width: 60, height: 40 },
      { width: 320, height: 200 },
      { width: 390, height: 844, safeLeft: 10, safeRight: 10 },
      { align: "start", offset: 6, viewportPadding: 8, matchAnchorWidth: false },
    );
    expect(nearRight.left).toBeGreaterThanOrEqual(18);
    expect(nearRight.left + 320).toBeLessThanOrEqual(390 - 18);

    const nearLeft = computePopoverPosition(
      { top: 80, bottom: 120, left: 10, right: 70, width: 60, height: 40 },
      { width: 320, height: 200 },
      { width: 390, height: 844, safeLeft: 10, safeRight: 10 },
      { align: "end", offset: 6, viewportPadding: 8, matchAnchorWidth: false },
    );
    expect(nearLeft.left).toBe(18);
    expect(nearLeft.left + 320).toBeLessThanOrEqual(390 - 18);
  });

  it("bounds maxHeight and vertical coordinates on tight viewports", () => {
    const pos = computePopoverPosition(
      { top: 200, bottom: 244, left: 16, right: 304, width: 288, height: 44 },
      { width: 288, height: 420 },
      { width: 320, height: 420, safeTop: 12, safeBottom: 20 },
      { align: "start", offset: 4, viewportPadding: 8, matchAnchorWidth: true },
    );

    expect(pos.top).toBeGreaterThanOrEqual(20);
    expect(pos.top + pos.maxHeight).toBeLessThanOrEqual(420 - 28 + 0.01);
  });
});
