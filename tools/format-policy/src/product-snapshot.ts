import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { canonicalBytes } from "@open-poke-dojo/cards";
import { z } from "zod";

export const fingerprint = (value: unknown) =>
  createHash("sha256").update(canonicalBytes(value)).digest("hex");
const productRow = z.strictObject({
  code: z.string(),
  salesDate: z.string().nullable(),
  series: z.union([z.string(), z.number().int()]).nullable(),
});
export type ProductRow = z.infer<typeof productRow>;

// Reproduce computeSnapshotDigests' seven-column JSON array, one row at a
// time. Product metadata is not part of that digest and needs a separate pin.
export function readProductSnapshot(path: string, sevenColumnSha256: string) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA query_only=ON; BEGIN");
    const hash = createHash("sha256").update("[");
    let first = true;
    for (const row of db
      .prepare(
        "SELECT id,name,yoren_code,card_type,commodity_code,list_json,detail_json FROM cards ORDER BY id",
      )
      .iterate()) {
      hash.update(
        (first ? "" : ",") +
          JSON.stringify([
            row.id,
            row.name,
            row.yoren_code,
            row.card_type,
            row.commodity_code,
            row.list_json,
            row.detail_json,
          ]),
      );
      first = false;
    }
    if (hash.update("]").digest("hex") !== sevenColumnSha256) throw Error("CARD_SNAPSHOT_MISMATCH");
    const rows = productRow
      .array()
      .parse(
        db
          .prepare(
            "SELECT commodity_code AS code, sales_date AS salesDate, series FROM commodity_products ORDER BY commodity_code COLLATE BINARY, sales_date COLLATE BINARY, typeof(series), series COLLATE BINARY",
          )
          .all(),
      );
    return { rows, sha256: fingerprint(rows) };
  } finally {
    db.close();
  }
}
