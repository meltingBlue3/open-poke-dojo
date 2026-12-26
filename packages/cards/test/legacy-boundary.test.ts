import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildPackage, canonicalBytes, readPackage } from "../src/index.js";

const sample = readFileSync(new URL("../../../content/packages/sample-1.json", import.meta.url));
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

test("a V2 trainer finishes automatically in V3 and the old instruction is not authorable", () => {
  const { sha256, schemaVersion, ...source } = JSON.parse(sample.toString());
  expect(schemaVersion).toBe(2);
  const loaded = readPackage(sample, sha);
  expect(loaded.sha256).toBe(sha256);
  expect(loaded.profiles.standard!.content.definitions.ball).toMatchObject({
    effect: [{ kind: "pay_discard_cost" }, { kind: "search_deck" }, { kind: "shuffle_deck" }],
  });
  expect(() => buildPackage(source, sha)).toThrow();
});

test("a valid digest cannot turn malformed V2 damage or early disposal into a silent no-op", () => {
  for (const change of ["damage", "early", "lost", "unknown field"]) {
    const body = JSON.parse(sample.toString());
    delete body.sha256;
    const effects = body.revisions[2].definition.effect;
    if (change === "damage")
      body.revisions[1].definition.attacks[0].damageBonus = { kind: "unknown" };
    if (change === "early") effects.reverse();
    if (change === "lost") effects.at(-1).destination = "lost_zone";
    if (change === "unknown field") effects.at(-1).unsupported = true;
    const bytes = canonicalBytes({ ...body, sha256: sha(canonicalBytes(body)) });
    expect(() => readPackage(bytes, sha), change).toThrow();
  }
});
