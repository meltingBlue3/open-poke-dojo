import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { checkBehaviorFileNames, checkGlobalCss } from "./check-code-health.mjs";

function withTempWorkspace(run) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opd-code-health-"));
  try {
    return run(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function writeRel(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, "utf8");
}

it("accepts domain-named behavior modules and rejects milestone or wave names", () => {
  withTempWorkspace((root) => {
    writeRel(root, "packages/rules/src/behaviors/combat-passives.ts", "export {};\n");
    writeRel(root, "packages/rules/src/behaviors/water-energy-selection.ts", "export {};\n");
    writeRel(root, "packages/rules/src/behaviors/rewrite.ts", "export {};\n");

    expect(checkBehaviorFileNames(root)).toEqual({ checked: 3, errors: [] });

    for (const bad of [
      "packages/rules/src/behaviors/m720-trainers.ts",
      "packages/rules/src/behaviors/M721-ex.ts",
      "packages/rules/src/behaviors/w4-staples.ts",
      "packages/rules/src/behaviors/trainers-wave2.ts",
      "packages/rules/src/behaviors/Wave3/custom.ts",
    ]) {
      writeRel(root, bad, "export {};\n");
    }

    const report = checkBehaviorFileNames(root);
    expect(report.checked).toBe(8);
    expect(report.errors).toHaveLength(5);
    expect(report.errors.some((e) => e.includes("m720-trainers.ts"))).toBe(true);
    expect(report.errors.some((e) => e.includes("M721-ex.ts"))).toBe(true);
    expect(report.errors.some((e) => e.includes("w4-staples.ts"))).toBe(true);
    expect(report.errors.some((e) => e.includes("trainers-wave2.ts"))).toBe(true);
    expect(report.errors.some((e) => e.includes("Wave3/custom.ts"))).toBe(true);
  });
});

it("freezes existing global CSS files and rejects new non-module stylesheets", () => {
  withTempWorkspace((root) => {
    writeRel(root, "apps/web/src/index.css", "@import 'tailwindcss';\n");
    writeRel(root, "apps/web/src/client.css", "body {}\n");
    writeRel(root, "apps/web/src/components/Widget.module.css", ".card {}\n");
    writeRel(root, "packages/ui/src/tokens.css", ":root {}\n");
    writeRel(root, "packages/ui/src/Badge.module.css", ".badge {}\n");

    const limits = [
      { rel: "apps/web/src/client.css", lines: 1, bytes: 8 },
      { rel: "packages/ui/src/tokens.css", lines: 1, bytes: 9 },
    ];

    expect(checkGlobalCss(root, limits)).toEqual({ checked: 2, errors: [] });

    // Adding a new non-module global CSS file in either apps/web/src or packages/ui/src fails.
    writeRel(root, "apps/web/src/components/newGlobal.css", ".oops {}\n");
    writeRel(root, "packages/ui/src/extra.css", ".oops {}\n");
    // Growing a frozen global sheet fails (even with CRLF line endings).
    writeRel(root, "apps/web/src/client.css", "body {}\r\n.extra {}\r\n");

    const report = checkGlobalCss(root, limits);
    expect(report.errors).toHaveLength(3);
    expect(report.errors.some((e) => e.includes("apps/web/src/components/newGlobal.css"))).toBe(
      true,
    );
    expect(report.errors.some((e) => e.includes("packages/ui/src/extra.css"))).toBe(true);
    expect(report.errors.some((e) => e.includes("Frozen CSS grew: apps/web/src/client.css"))).toBe(
      true,
    );
  });
});

it("reports stale frozen CSS entries when a legacy stylesheet is removed", () => {
  withTempWorkspace((root) => {
    writeRel(root, "apps/web/src/index.css", "@import 'tailwindcss';\n");
    const limits = [{ rel: "apps/web/src/removed.css", lines: 10, bytes: 100 }];

    const report = checkGlobalCss(root, limits);
    expect(report.checked).toBe(0);
    expect(report.errors).toHaveLength(1);
    expect(report.errors[0]).toContain("Stale frozen CSS entry");
  });
});
