import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { runContentCli } from "./process.js";

test("one deterministic Git artifact, check digest and refuse accidental replacement", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "opd-package-"));
  try {
    const input = resolve(import.meta.dirname, "../examples/starter.json");
    const args = ["build", "--input", input, "--out", "v1.json"];
    const first = await runContentCli(cwd, ...args);
    expect(first.status, first.stderr).toBe(0);
    const bytes = readFileSync(join(cwd, "v1.json"), "utf8");
    expect(bytes).toBe(
      readFileSync(resolve(import.meta.dirname, "../../../content/packages/sample-1.json"), "utf8"),
    );
    const pkg = JSON.parse(bytes);
    expect(JSON.parse(first.stdout)).toEqual({ version: "sample-1", sha256: pkg.sha256 });
    expect(await runContentCli(cwd, ...args)).toEqual(first);
    expect(await runContentCli(cwd, "check", "--input", "v1.json")).toEqual(first);
    writeFileSync(join(cwd, "v1.json"), bytes.replace("sample-1", "sample-2"));
    const check = await runContentCli(cwd, "check", "--input", "v1.json");
    expect(check.status).toBe(1);
    expect(check.stderr).toContain("PACKAGE_DIGEST_MISMATCH");
    expect((await runContentCli(cwd, ...args)).status).toBe(1);
    expect(readFileSync(join(cwd, "v1.json"), "utf8")).toContain("sample-2");
    writeFileSync(join(cwd, "bad.json"), '{"cards":[],"cards":[]}');
    expect(
      (await runContentCli(cwd, "build", "--input", "bad.json", "--out", "bad.out")).stderr,
    ).toContain("duplicate key");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
