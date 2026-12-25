import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  runCardPipeline,
  freezeSourceSnapshot,
  type RawCardRow,
  type CorrectionDecision,
} from "@open-poke-dojo/card-import";

// Isolated spec 13 round trip using a fabricated scope and the test extracts
// from matrix.test.ts. This store has no publishing authority.
export function raw(id: number, name: string, cardType: string, fields: object): RawCardRow {
  const common = { id, cardType, yorenCode: String(id), commodityCode: "S" };
  return {
    id,
    name,
    card_type: cardType,
    yoren_code: String(id),
    commodity_code: "S",
    image_url: null,
    cdn_image_url: null,
    updated_at: null,
    local_image_path: null,
    list_json: JSON.stringify({ ...common, name }),
    detail_json: JSON.stringify({ ...common, cardName: name, ...fields }),
  };
}
const mon = {
  evolveText: "基础",
  hp: 60,
  attribute: "11",
  weaknessType: "6",
  weaknessFormula: "×2",
  regulationMarkText: "B",
  abilityItemList: [
    { abilityName: "啃咬", abilityText: "none", abilityCost: "11", abilityDamage: "20" },
  ],
};
const rows = [
  raw(1, "基本草能量", "3", { energyType: "1", energyTypeText: "基本能量" }),
  raw(209, "伊布", "1", { ...mon, retreatCost: 1 }),
  raw(881, "高级球", "2", {
    trainerType: "1",
    trainerTypeText: "物品",
    regulationMarkText: "A",
    ruleText:
      "这张卡牌，只有将自己的2张手牌放于弃牌区后才可使用。\n\n将自己牌库中的1张宝可梦，在给对手看过之后，加入手牌。并重洗牌库。|在自己的回合可以使用任意张物品卡。",
  }),
  raw(13927, "皮卡丘", "1", mon),
];

export function confirm(
  dir: string,
  transform = (row: RawCardRow): RawCardRow => row,
  decisions?: readonly CorrectionDecision[],
) {
  return confirmRows(dir, rows.map(transform), decisions);
}

export function confirmRows(
  dir: string,
  fixtureRows: readonly RawCardRow[],
  decisions?: readonly CorrectionDecision[],
) {
  const sqlitePath = join(dir, "source.sqlite3"),
    db = new DatabaseSync(sqlitePath);
  try {
    const keys = Object.keys(rows[0]!) as (keyof RawCardRow)[];
    db.exec("CREATE TABLE cards(" + keys.join(",") + ")");
    const insert = db.prepare("INSERT INTO cards VALUES(" + keys.map(() => "?").join(",") + ")");
    for (const row of fixtureRows)
      insert.run(
        ...keys.map((key) => {
          const value = row[key];
          if (value === undefined) throw Error("Missing fixture SQL column: " + key);
          return value;
        }),
      );
  } finally {
    db.close();
  }
  const matrix09Path = resolve(
    import.meta.dirname,
    "../../../docs/specs/battle-rules/data/09-rule-coverage.json",
  );
  const coverage = {
    sourceSystem: "wishlab-sqlite",
    dataset: "cards",
    region: "CN",
    language: "zh-CN",
    scopeKind: "full_snapshot" as const,
    completeCredential: true,
    effectiveAt: "2026-12-15T00:00:00Z",
  };
  const { printIdsSha256, sevenColumnSha256 } = freezeSourceSnapshot(fixtureRows, coverage).digests;
  const scope = {
    ...coverage,
    attestation: {
      sourceRevision: "test",
      reviewedBy: "isolated-test",
      printCount: fixtureRows.length,
      printIdsSha256,
      sevenColumnSha256,
    },
  };
  const decisionArgs: string[] = [];
  if (decisions) {
    const path = join(dir, "decisions.json");
    writeFileSync(path, JSON.stringify(decisions));
    decisionArgs.push("--decisions", path);
  }
  const probe = runCardPipeline({
    scope,
    sqlitePath,
    matrix09Path,
    purpose: "formal",
    ...(decisions ? { decisions } : {}),
  });
  const scopeFile = join(dir, "scope.json");
  writeFileSync(
    scopeFile,
    JSON.stringify({
      ...scope,
      attestation: {
        ...scope.attestation,
        approvedMatrixDiffSha256: probe.verification.matrixDiffSha256,
      },
    }),
  );
  const cli = resolve(import.meta.dirname, "../../card-import/dist/cli.js");
  const result = spawnSync(
    process.execPath,
    [
      cli,
      ...decisionArgs,
      "--db",
      sqlitePath,
      "--verify-09",
      matrix09Path,
      "--scope",
      scopeFile,
      "--out",
      dir,
      "--handoff-id",
      "test-intake",
    ],
    { encoding: "utf8" },
  );
  if (result.status !== 0) throw Error(result.stderr);
  return JSON.parse(result.stdout) as { batchId: string; manifestSha256: string };
}
