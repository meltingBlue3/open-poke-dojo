import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { authoringInput } from "../src/authoring.js";
import { deriveMembership } from "../src/membership.js";
import { authoringSchema } from "../src/membership-schema.js";

const root = resolve(import.meta.dirname, "../../..");
const read = (path: string) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
function fixture() {
  const x = authoringSchema.parse(read("tools/card-content/examples/starter.json"));
  const { facts } = authoringSchema.parse(
    authoringInput(resolve(root, "content/source")),
  ).eligibility;
  const y87 = read("content/source/cards/GC-001861.json");
  const old = y87.prints.find((p: { printId: string }) => p.printId === "cn:4340") ?? {
    gameplayId: "GC-001861",
    printId: "cn:4340",
    setCode: "CS1DC",
    collectorNumber: "174/207",
  };
  const source = read("content/source/eligibility/policies.json");
  x.prints.push(
    y87.prints.find((p: { printId: string }) => p.printId === "cn:11938"),
    old,
  );
  x.revisions.push(...y87.revisions);
  x.reviewedDefinitions.push("GC-001861.v1");
  const baseline = deriveMembership(x).lock.formats[0];
  x.eligibility.facts = facts.filter((f: { printId: string }) =>
    ["cn:11938", "cn:4340"].includes(f.printId),
  );
  x.eligibility.policies = source;
  x.formats.push(read("content/source/formats/05-era-cs4ac-cs4bc.json"));
  x.presets.push({
    id: "witness-scope-fixture",
    name: "fixture",
    accentHex: "#123456",
    format: "era-cs4ac-cs4bc",
    cards: [{ printId: "cn:11938", count: 1 }],
  });
  return { x, baseline };
}

test("source-policy admits exact reviewed practice print and pins old witness without expanding an existing roster format", () => {
  const { x, baseline } = fixture();
  const got = deriveMembership(x);
  const f = got.lock.formats[1]!;
  const bodyFormat = got.body.formats[1]!;
  expect(got.lock.formats[0]).toEqual(baseline);
  expect(bodyFormat.playablePrintIds).toEqual(["cn:4340", "cn:11938"]);
  expect(f.playablePrints).toBe("cn:4340,cn:11938");
  expect(bodyFormat.effectiveDefinitions).toEqual([
    { gameplayId: "GC-001861", definitionId: "GC-001861.v1" },
  ]);
  expect(f.contributingFactsCount).toBe(2);
  expect(f.rules).toMatchObject({
    firstTurn: { attack: false, supporter: false },
    toolsAreItems: true,
  });

  const altered = fixture();
  altered.x.eligibility.policies[0]!.practiceReprints.find(
    (l) => l.id === "catalog-substitute-11938-4340",
  )!.catalogWitness!.definitionId = "different";
  expect(() => deriveMembership(altered.x)).toThrow(/STALE_CATALOG_WITNESS_DEFINITION/);
  const notReviewed = fixture().x;
  notReviewed.reviewedDefinitions = notReviewed.reviewedDefinitions.filter(
    (id) => id !== "GC-001861.v1",
  );
  expect(deriveMembership(notReviewed).body.formats[1]!.playablePrintIds).toEqual([]);
});

test("standard keeps reviewed-practice while historical era formats opt into source policy", () => {
  expect(read("content/source/formats/01-standard.json").membership.kind).toBe("reviewed-practice");
  for (const name of [
    "02-era-csv3c",
    "03-era-csve1c2",
    "04-era-cs6ac-cs6bc",
    "05-era-cs4ac-cs4bc",
    "06-era-cs2.5c",
    "07-era-cs1.5c",
  ])
    expect(read(`content/source/formats/${name}.json`).membership).toMatchObject({
      kind: "source-policy",
      mode: "practice",
    });
  expect(read("content/source/formats/05-era-cs4ac-cs4bc.json")).toMatchObject({
    id: "era-cs4ac-cs4bc",
    eraId: "CS4aC+CS4bC",
    legalMarks: ["C", "D", "E"],
    membership: { kind: "source-policy", mode: "practice", asOf: "2024-03-01" },
  });
});
