import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect } from "vitest";

const snapshot = fileURLToPath(
  new URL("../../../../artifacts/source/cards-frozen.sqlite3", import.meta.url),
);
export const frozenSource =
  process.env.OPD_BATCH_SQLITE || (existsSync(snapshot) ? snapshot : undefined);

interface Evidence {
  unique: readonly string[];
  sha: string;
  mirrors?: readonly string[];
  allSha?: string;
}

export function assertFrozenSourceEvidence(spec: readonly Evidence[], path = frozenSource) {
  if (!path) throw Error("Missing frozen snapshot, set OPD_BATCH_SQLITE");
  const url = pathToFileURL(path);
  url.search = "?mode=ro&immutable=1";
  const db = new DatabaseSync(url.href, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON");
    const query = db.prepare(
      "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards WHERE id=?",
    );
    function digest(ids: readonly string[]) {
      if (!ids.length || new Set(ids).size !== ids.length)
        throw Error("Empty or duplicate evidence IDs");
      const rows = ids
        .map((uid) => {
          const id = Number(uid.slice(3));
          if (!Number.isSafeInteger(id) || id < 1 || uid !== "cn:" + id)
            throw Error("Invalid frozen source UID: " + uid);
          return id;
        })
        .sort((a, b) => a - b)
        .map((id) => {
          const row = query.get(id);
          if (!row) throw Error("Missing frozen print " + id);
          return Object.values(row);
        });
      return createHash("sha256").update(JSON.stringify(rows), "utf8").digest("hex");
    }
    for (const { unique, mirrors = [], sha, allSha } of spec) {
      expect(digest(unique), "registered " + unique.join(",")).toBe(sha);
      if (mirrors.length || allSha !== undefined)
        expect(digest([...unique, ...mirrors]), "including mirrors " + mirrors.join(",")).toBe(
          allSha,
        );
    }
  } finally {
    db.close();
  }
}
