import { expect, it } from "vitest";
import {
  PROTECTED_CORE_PREFIXES,
  checkCardIsolation,
  gitChangedPaths,
} from "./check-card-isolation.mjs";

it("accepts pure card-content, rules, and docs changes", () => {
  const report = checkCardIsolation([
    "content/source/cards/Y1366.json",
    "content/source/authoring.lock.json",
    "packages/rules/src/behaviors/litmus.ts",
    "packages/rules/test/m64-litmus.test.ts",
    "docs/how-to/author-card-rules.md",
  ]);
  expect(report).toEqual({ ok: true, checked: 5, errors: [] });
});

it("rejects edits to protected core directories, frozen tool tests, or unapproved root scripts", () => {
  expect(checkCardIsolation([])).toMatchObject({ ok: false });
  for (const forbidden of [
    "packages/engine/src/resolution/frame.ts",
    "packages/cards/src/package/definition.ts",
    "packages/protocol/src/battle.ts",
    "apps/web/src/components/battle/BattleFieldCard.tsx",
    "tools/card-content/test/m64-litmus-content.test.ts",
    "scripts/check-code-health.mjs",
  ]) {
    const report = checkCardIsolation(["content/source/cards/Y1366.json", forbidden]);
    expect(report.ok, forbidden).toBe(false);
    expect(report.errors[0]).toContain(forbidden);
  }
});

it("verifies the real M6.4b 3-card litmus commit touched zero core files", () => {
  const paths = gitChangedPaths("4b4144c..eecfa4c");
  expect(paths.length).toBeGreaterThan(0);
  const coreHits = paths.filter((p) =>
    PROTECTED_CORE_PREFIXES.some((prefix) => p.startsWith(prefix)),
  );
  expect(coreHits).toEqual([]);
});
