export const REPO_URL = "https://github.com/meltingBlue3/open-poke-dojo";
export const ISSUES_URL = "https://github.com/meltingBlue3/open-poke-dojo/issues";
export const APP_VERSION = "0.1.0";
export const SHORT_COMMIT_LENGTH = 7;

const COMMIT_SHA_RE = /^[0-9a-f]{7,40}$/i;

export interface AppBuildInfo {
  readonly version: string;
  /** Validated lowercase Git commit SHA (7–40 hex chars), or null when unavailable. */
  readonly commit: string | null;
  /** 7-character short SHA for compact UI display, or null when unavailable. */
  readonly shortCommit: string | null;
  /** Display label for commit badges (short SHA or "dev"). */
  readonly commitLabel: string;
}

export function normalizeGitCommit(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toLowerCase();
  return COMMIT_SHA_RE.test(trimmed) ? trimmed : null;
}

export function createBuildInfo(rawCommit: unknown, version = APP_VERSION): AppBuildInfo {
  const commit = normalizeGitCommit(rawCommit);
  const shortCommit = commit ? commit.slice(0, SHORT_COMMIT_LENGTH) : null;
  return {
    version,
    commit,
    shortCommit,
    commitLabel: shortCommit ?? "dev",
  };
}

export function getCommitUrl(commit: string | null, repoUrl = REPO_URL): string | null {
  const normalized = normalizeGitCommit(commit);
  if (!normalized) return null;
  return `${repoUrl.replace(/\/+$/, "")}/commit/${normalized}`;
}

export function formatBuildLabel(info: AppBuildInfo = APP_BUILD_INFO): string {
  return `v${info.version} · ${info.commitLabel}`;
}

export const APP_BUILD_INFO: AppBuildInfo = createBuildInfo(import.meta.env?.VITE_GIT_COMMIT);
