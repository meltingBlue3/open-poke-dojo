import { runContentCli } from "./process.js";
import { confirm } from "./confirmed-fixture.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

test("CP03/05/06 offline intake binds one verified receipt, isolates a missing retreat and preserves exact members", async () => {
  const dir = mkdtempSync(join(tmpdir(), "opd-intake-"));
  try {
    const { batchId, manifestSha256 } = confirm(dir);
    const args = [
      "--store",
      dir,
      "--confirmed-batch",
      batchId,
      "--manifest-sha256",
      manifestSha256,
    ];

    const inspect = await runContentCli(
      dir,
      "inspect-source",
      ...args,
      "--prints",
      "cn:1,cn:209,cn:881,cn:13927",
    );
    expect(inspect.status, inspect.stderr).toBe(0);
    const parsed = JSON.parse(inspect.stdout);
    expect(
      parsed.prints.map((p: { slots: { memberId: string }[] }) => p.slots[0]?.memberId).slice(0, 3),
    ).toEqual(["B01", "D0033", "T0297.2"]);
    expect(parsed.prints[1]).toMatchObject({
      yorenCode: "209",
      commodityCode: "S",
      collectionNumber: null,
      slots: [{ memberId: "D0033", cost: [11] }],
    });
    expect(parsed.prints[3]).toMatchObject({
      printId: "cn:13927",
      availability: "review_or_reject_only",
    });
    expect(parsed.prints[3].missing).toContain("detail.retreatCost");
    expect(parsed.prints[3].fields).not.toHaveProperty(["detail.retreatCost"]);
    expect(parsed.prints[1].fields["detail.retreatCost"]).toMatchObject({
      state: "present",
      raw: 1,
    });
    expect(parsed.prints[2].fields["detail.ruleText"].raw).toContain(
      "|在自己的回合可以使用任意张物品卡。",
    );
    expect(parsed.prints[1].rawSlots[0].rawName).toBeTruthy();
    const forged = await runContentCli(
      dir,
      "inspect-source",
      ...args.slice(0, -1),
      "0".repeat(64),
      "--prints",
      "cn:209",
    );
    expect(forged.status).toBe(1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
