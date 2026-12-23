import { randomUUID } from "node:crypto";
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { canonicalBytes } from "@open-poke-dojo/cards";
import { lockPath, read } from "./authoring.js";
import type { deriveMembership } from "./membership.js";
type Lock = ReturnType<typeof deriveMembership>["lock"];
export function checkLock(input: string, generated: Lock) {
  const path = lockPath(input);
  try {
    if (Buffer.from(canonicalBytes(generated)).equals(canonicalBytes(read(path)))) return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  throw Error(
    "STALE_AUTHORING_LOCK: " + path + "; run card-content refresh-lock and review the Git diff",
  );
}
export function refreshLock(input: string, generated: Lock) {
  const path = lockPath(input);
  const temp = path + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, JSON.stringify(generated, null, 2) + "\n", { flag: "wx" });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
  return path;
}
