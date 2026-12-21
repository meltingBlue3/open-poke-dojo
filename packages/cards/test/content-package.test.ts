import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { buildPackage, readPackage, canonicalBytes } from "../src/index.js";

const source = () =>
  JSON.parse(
    readFileSync(
      new URL("../../../tools/card-content/examples/starter.json", import.meta.url),
      "utf8",
    ),
  );
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
test("a Git package supports multiple prints and slots with no parallel rule metadata", () => {
  const input = source();
  const mon = input.cards[1];
  mon.prints.push({ printId: 900 });
  mon.definition.attacks.push({ id: "another", name: "第二招", cost: [1, 1], damage: 50 });
  mon.definition.abilities.push({ id: "one", name: "回复", mechanic: "heal" });
  const bytes = buildPackage(input, sha);
  const { sha256, ...body } = JSON.parse(Buffer.from(bytes).toString());
  expect(sha256).toBe(sha(canonicalBytes(body)));
  const loaded = readPackage(bytes, sha);
  expect(loaded.content.prints[900]!.gameplayId).toBe("eevee");
  expect(loaded.catalog[900]!.attacksSummary).toHaveLength(2);
  expect(loaded.catalog[209]!.abilitiesSummary[0]!.id).toBe("one");
  expect(Object.isFrozen(loaded.content.definitions.eevee)).toBe(true);
  input.cards.reverse();
  expect(buildPackage(input, sha)).toEqual(bytes);
  expect(() =>
    readPackage(canonicalBytes({ ...body, sha256, version: "different" }), sha),
  ).toThrow();
});
test("invalid declarations, references and unhandled effects fail the build", () => {
  for (const edit of [
    (x: ReturnType<typeof source>) => x.cards.push(x.cards[0]),
    (x: ReturnType<typeof source>) =>
      x.cards[1].definition.attacks.push(x.cards[1].definition.attacks[0]),
    (x: ReturnType<typeof source>) => x.cards[2].definition.effect.reverse(),
    (x: ReturnType<typeof source>) => x.cards[2].definition.effect.push({ kind: "guess" }),
    (x: ReturnType<typeof source>) => x.unresolvedCombinations.push(["D0033", "missing"]),
    (x: ReturnType<typeof source>) => (x.presets[0].cards[0].count = 2),
    (x: ReturnType<typeof source>) => (x.version = "verification"),
  ]) {
    const input = source();
    edit(input);
    expect(() => buildPackage(input, sha)).toThrow();
  }
});
