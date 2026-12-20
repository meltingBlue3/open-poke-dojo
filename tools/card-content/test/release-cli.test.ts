import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { operator, target } from "./release-credentials.js";
import { readContentJson } from "@open-poke-dojo/cards";

test("the offline signer cannot dispatch a command or fall back to the server database", () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-signature-"));
  try {
    const signer = operator("admin");
    const key = join(dir, "private.pem");
    writeFileSync(key, signer.privatePem, { mode: 0o600 });
    const command = {
      action: "stop",
      region: "CN",
      language: "zh-CN",
      format: "standard",
      decisionDigest: "a".repeat(64),
      expected: [{ mode: "solo_mirror", epoch: 2, decisionDigest: "a".repeat(64) }],
    };
    const payload = {
      schemaVersion: "opd.release.v1",
      keyId: "admin",
      operationId: "example",
      reason: "review",
      command,
      ...target,
    };
    writeFileSync(join(dir, "input"), JSON.stringify(payload));
    const clean = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !/^OPD_|^PG/iu.test(k)),
    );
    const env = {
      ...clean,
      OPD_RELEASE_KEY_FILE: key,
      DATABASE_URL: "postgres://do-not-use.invalid/do-not-use",
    };
    const run = (...args: string[]) =>
      execFileSync(process.execPath, [resolve(import.meta.dirname, "../dist/cli.js"), ...args], {
        cwd: dir,
        encoding: "utf8",
        env,
        windowsHide: true,
        stdio: "pipe",
      });
    const output = run("sign-release", "--request", "input", "--out", "signed");
    expect(JSON.parse(output)).toMatchObject({
      schemaVersion: 1,
      operation: "sign-release",
      operationId: "example",
    });
    expect(output).not.toContain("PRIVATE KEY");
    expect(readContentJson(readFileSync(join(dir, "signed")))).toEqual({
      request: payload,
      signature: expect.stringMatching(/^[a-f0-9]{128}$/u),
    });
    expect(() => run("sign-release", "--request", "input", "--out", "signed")).toThrow(
      "SIGNATURE_WRITE_FAILED",
    );
    writeFileSync(join(dir, "invalid"), JSON.stringify({ ...payload, approved: true }));
    expect(() => run("sign-release", "--request", "invalid", "--out", "unused")).toThrow(
      "INVALID_RELEASE_REQUEST",
    );
    expect(() => run("revoke", "--realm", "rehearsal", "--request", "invalid")).toThrow(
      "INVALID_RELEASE_REQUEST",
    );
    expect(() => run("stop", "--realm", "rehearsal", "--request", "signed")).toThrow(
      /RELEASE_CONFIGURATION/,
    );
    expect(() => run("activate", "--realm", "rehearsal", "--request", "signed")).toThrow(
      /COMMAND_MISMATCH/,
    );
    expect(() => run("stop", "--realm", "production", "--request", "signed")).toThrow(
      /RELEASE_FORBIDDEN/,
    );
    expect(() =>
      run("stop", "--realm", "rehearsal", "--request", "signed", "--operator", "admin"),
    ).toThrow(/INVALID_RELEASE_REQUEST/);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
});
