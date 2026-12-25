import { randomUUID } from "node:crypto";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { canonicalBytes, contentLimits, readContentJson } from "@open-poke-dojo/cards";
import { lockPath, readBoundedFile } from "./authoring.js";
import type { deriveMembership } from "./membership.js";
type Lock = ReturnType<typeof deriveMembership>["lock"];
const reviewBytes = (lock: Lock) => Buffer.from(JSON.stringify(lock, null, 2) + "\n");
export function checkLock(input: string, generated: Lock) {
  const path = lockPath(input);
  try {
    const expected = reviewBytes(generated);
    const bytes = readBoundedFile(path, Math.max(expected.byteLength, contentLimits.bytes));
    // An exact generated lock can be larger than a single package codec row.
    // Compare bytes before parsing. This cannot bless a duplicate key,
    // changed member, or stale revision pin. Small hand-formatted locks retain
    // the original, strict duplicate-key-aware comparison.
    if (bytes.equals(expected)) return;
    if (
      bytes.length <= contentLimits.bytes &&
      Buffer.from(canonicalBytes(generated)).equals(
        canonicalBytes(readContentJson(bytes, "authoring")),
      )
    )
      return;
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code !== "ENOENT" &&
      !(error instanceof Error && error.message === "RESOURCE_LIMIT")
    )
      throw error;
  }
  throw Error(
    "STALE_AUTHORING_LOCK: " + path + "; run card-content refresh-lock and review the Git diff",
  );
}
export function refreshLock(input: string, generated: Lock) {
  const path = lockPath(input);
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, reviewBytes(generated), { flag: "wx" });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
  return path;
}
