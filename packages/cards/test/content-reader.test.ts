import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  canonicalBytes,
  normalizeHistoricalPackage,
  normalizePackageV2ToV3,
  packageBodySchema,
  readPackage,
} from "../src/index.js";

const sample = readFileSync(
  new URL("../../../content/packages/sample-1.json", import.meta.url),
  "utf8",
);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
function unsigned() {
  const { sha256: _digest, ...body } = JSON.parse(sample);
  return body;
}
function currentBody() {
  const body = unsigned();
  return Object.assign(body, normalizeHistoricalPackage(body));
}
const sign = (body: object) => canonicalBytes({ ...body, sha256: sha(canonicalBytes(body)) });

test("only the root digest is removed, with its adjacent comma, from canonical UTF-8", () => {
  const input = unsigned();
  input.prints[0].slotText = { sha256: "a".repeat(64), note: '𠀀 "sha256":"假值"' };
  const bytes = sign(input);
  const padded = Buffer.concat([Buffer.from("prefix"), bytes, Buffer.from("suffix")]);
  const view = padded.subarray(6, -6);
  expect(readPackage(view, sha).version).toBe(input.version);
  expect(Buffer.compare(view, bytes)).toBe(0);

  // A missing version is a schema error after a valid digest in the last position.
  const partial = { schemaVersion: 3, note: "中文𠀀", nested: { sha256: "a".repeat(64) } };
  expect(() => readPackage(sign(partial), sha)).toThrow(/"version"/);
  expect(() => readPackage(canonicalBytes({ ...partial, sha256: "0".repeat(64) }), sha)).toThrow(
    "PACKAGE_DIGEST_MISMATCH",
  );
  for (const bad of ["", "A".repeat(64), "f".repeat(63), "f".repeat(65), 1, null]) {
    expect(() => readPackage(canonicalBytes({ ...partial, sha256: bad }), sha)).toThrow(/"sha256"/);
  }
});

test("nested effects keep their individual error messages and node paths", () => {
  const body = currentBody();
  body.revisions[2].definition.effect = [
    {
      kind: "pay_discard_cost",
      count: 1,
      filter: "item",
      predicate: { kind: "basic", value: true },
    },
    { kind: "evolve_from_deck", target: "source", max: 2 },
    { kind: "evolve_from_deck", target: "bench" },
  ];
  const issues = [
    "Cost filter and predicate are mutually exclusive",
    "Source evolution may select only one host",
    "Invalid search limits",
  ].map((message, i) => ({
    code: "custom",
    path: ["revisions", 2, "definition", "effect", i],
    message,
  }));
  issues.push({
    code: "custom",
    path: ["revisions", 2, "definition", "effect"],
    message:
      "Predicate costs must precede unrestricted costs and cannot overlap other restricted costs",
  });
  expect(() => readPackage(sign(body), sha)).toThrow(expect.objectContaining({ issues }));
});

test("an extra top-level field cannot disappear before digest or strict schema validation", () => {
  const doc = JSON.parse(sample);
  const extra = { ...doc, ["__proto__"]: {} };
  expect(() => readPackage(canonicalBytes(extra), sha)).toThrow("PACKAGE_DIGEST_MISMATCH");
  delete extra.sha256;
  expect(() => readPackage(sign(extra), sha)).toThrow(/unrecognized_keys/);
});

test("signed packages retain scalar constraints, error codes and paths inside strict rows", () => {
  const body = currentBody();
  body.prints[0].gameplayId = "constructor";
  body.prints[1].slotText = { toString: "invalid key" };
  body.revisions[1].definition.attacks[0].cost = [12, 0, "1"];
  body.formats[0].effectiveDefinitions[0].definitionId = "bad id";
  body.presets[0].extra = true;
  const signed = sign(body);
  const cost = ["revisions", 1, "definition", "attacks", 0, "cost"];
  expect(() => readPackage(signed, sha)).toThrow(
    expect.objectContaining({
      issues: [
        { code: "custom", path: ["prints", 0, "gameplayId"] },
        { code: "custom", path: ["prints", 1, "slotText", "toString"] },
        { code: "custom", path: [...cost, 0] },
        { code: "too_small", path: [...cost, 1] },
        { code: "custom", path: [...cost, 1] },
        { code: "invalid_type", path: [...cost, 2] },
        { code: "invalid_string", path: ["formats", 0, "effectiveDefinitions", 0, "definitionId"] },
        { code: "unrecognized_keys", path: ["presets", 0] },
      ].map((issue) => expect.objectContaining(issue)),
    }),
  );
});

test("all applicable refinements run on dirty rows in order with their original paths", async () => {
  const input = currentBody();
  delete input.schemaVersion;
  const card = input.revisions[1].definition;
  Object.assign(card.attacks[0], {
    cost: [0],
    coin: { count: 1, per: 10 },
    preDamageSwitch: "self",
    damageExpr: { kind: "const", value: 0 },
  });
  card.energyProfile = {
    units: [[1]],
    hostPredicate: { kind: "basic", value: true },
    onActiveAttackDamageAttribute: 1,
  };
  const definition = ["revisions", 1, "definition"];
  const attack = [...definition, "attacks", 0];
  const result = packageBodySchema.safeParse(input);
  const asyncResult = await packageBodySchema.safeParseAsync(input);
  if (result.success || asyncResult.success) throw Error("expected invalid package data");
  expect(result.error.issues).toEqual(asyncResult.error.issues);
  expect(result.error.issues.slice(2)).toEqual(
    [
      [attack, "Choose one pre-damage continuation"],
      [attack, "Conflicting coin damage formula"],
      [definition, "Host predicates require a special Energy"],
      [definition, "Energy damage response requires special Energy and effects"],
    ].map(([path, message]) => ({ code: "custom", path, message })),
  );
});

test("V3 verifies its numeric archive before normalizing; V4 never accepts a numeric print", () => {
  const original = unsigned();
  const v3 = normalizePackageV2ToV3(original);
  const bytes = sign(v3);
  const actual = readPackage(bytes, sha);
  const expected = readPackage(Buffer.from(sample), sha);
  expect(actual.sha256).toBe(sha(canonicalBytes(v3)));
  expect(actual.profiles.standard!.content).toEqual(expected.profiles.standard!.content);
  expect(actual.presets).toEqual(expected.presets);
  const v4 = currentBody();
  for (const change of [
    () => {
      v4.prints[0].printId = 1;
    },
    () => {
      v4.formats[0].playablePrintIds[0] = 1;
    },
    () => {
      v4.presets[0].cards[0].printId = 1;
    },
  ]) {
    Object.assign(v4, currentBody());
    change();
    expect(() => readPackage(sign(v4), sha)).toThrow();
  }
});
