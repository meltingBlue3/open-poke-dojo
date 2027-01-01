import { describe, expect, it } from "vitest";
import {
  APP_VERSION,
  createBuildInfo,
  formatBuildLabel,
  getCommitUrl,
  normalizeGitCommit,
  REPO_URL,
  SHORT_COMMIT_LENGTH,
} from "../src/buildInfo";

const SAMPLE_SHA = "98677616abcdef0123456789abcdef0123456789";

describe("Frontend build commit metadata helpers", () => {
  it("normalizes valid 7–40 character hex commit SHAs and rejects malformed input", () => {
    expect(normalizeGitCommit(`  ${SAMPLE_SHA.toUpperCase()} \n`)).toBe(SAMPLE_SHA);
    expect(normalizeGitCommit("AbCd123")).toBe("abcd123");
    expect(normalizeGitCommit("123456")).toBeNull();
    expect(normalizeGitCommit(`${SAMPLE_SHA}a`)).toBeNull();
    expect(normalizeGitCommit("not-a-sha")).toBeNull();
    expect(normalizeGitCommit("9867761;rm -rf /")).toBeNull();
    expect(normalizeGitCommit("")).toBeNull();
    expect(normalizeGitCommit(undefined)).toBeNull();
    expect(normalizeGitCommit(1234567)).toBeNull();
  });

  it("builds compact commit display metadata with a safe dev fallback", () => {
    const info = createBuildInfo(SAMPLE_SHA);
    expect(info).toEqual({
      version: APP_VERSION,
      commit: SAMPLE_SHA,
      shortCommit: SAMPLE_SHA.slice(0, SHORT_COMMIT_LENGTH),
      commitLabel: SAMPLE_SHA.slice(0, SHORT_COMMIT_LENGTH),
    });
    expect(formatBuildLabel(info)).toBe(`v${APP_VERSION} · ${SAMPLE_SHA.slice(0, 7)}`);
    expect(getCommitUrl(info.commit)).toBe(`${REPO_URL}/commit/${SAMPLE_SHA}`);

    const fallback = createBuildInfo(undefined);
    expect(fallback).toEqual({
      version: APP_VERSION,
      commit: null,
      shortCommit: null,
      commitLabel: "dev",
    });
    expect(formatBuildLabel(fallback)).toBe(`v${APP_VERSION} · dev`);
    expect(getCommitUrl(fallback.commit)).toBeNull();
  });
});
