import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, expect } from "vitest";
import { assertFrozenSourceEvidence } from "./frozen-source-evidence.js";
test("frozen evidence sorts numeric IDs and checks mirrors independently", () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-evidence-"));
  try {
    const path = join(dir, "cards.sqlite3");
    const db = new DatabaseSync(path);
    try {
      db.exec(
        "CREATE TABLE cards(id INTEGER PRIMARY KEY,name,yoren_code,card_type,commodity_code,list_json,detail_json)",
      );
      for (const id of [10, 20, 2])
        db.prepare("INSERT INTO cards VALUES (?,'测试','P1','1','30thC','{}','{}')").run(id);
    } finally {
      db.close();
    }
    const spec = {
      unique: ["cn:10", "cn:2"],
      mirrors: ["cn:20"],
      sha: "ccacac67e278d77d05dc55662ce8098d7b16b7ec9d6c9a5e3740f9ebd29b2f48",
      allSha: "199b8947f5976d1826fe08a2928af5a19715fe4f79dfb1c739fe7dd4a043be01",
    };
    assertFrozenSourceEvidence([spec], path);
    expect(() => assertFrozenSourceEvidence([{ ...spec, allSha: spec.sha }], path)).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
