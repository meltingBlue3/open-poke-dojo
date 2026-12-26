import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { checkCardIsolation, gitChangedPaths } from "./check-card-isolation.mjs";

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

it("reads git diff ranges accurately in an isolated repository", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "opd-card-isolation-"));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: tmp,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "Test",
        GIT_AUTHOR_EMAIL: "test@example.com",
        GIT_COMMITTER_NAME: "Test",
        GIT_COMMITTER_EMAIL: "test@example.com",
      },
      stdio: "pipe",
    });
  try {
    git("init");
    fs.mkdirSync(path.join(tmp, "content", "source", "cards"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "packages", "rules", "src"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "README.md"), "base\n");
    git("add", ".");
    git("commit", "-m", "base");

    fs.writeFileSync(path.join(tmp, "content", "source", "cards", "Y9999.json"), "{}\n");
    fs.writeFileSync(path.join(tmp, "packages", "rules", "src", "card.ts"), "export {};\n");
    git("add", ".");
    git("commit", "-m", "card-only");

    const paths = gitChangedPaths("HEAD~1..HEAD", tmp);
    expect(paths.sort()).toEqual(["content/source/cards/Y9999.json", "packages/rules/src/card.ts"]);
    expect(checkCardIsolation(paths)).toEqual({ ok: true, checked: 2, errors: [] });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
