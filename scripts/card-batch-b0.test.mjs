import { createBatchSource } from "./card-batch-fixture.mjs";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { read, shards } from "./card-batch-io.mjs";
import { protectHistory, sync } from "./card-batch-sync.mjs";
import { coverage } from "./card-batch-meta-priority.mjs";

test("source-key scopes additions to a single batch and validates registry before publishing", async () => {
  const root = mkdtempSync(join(tmpdir(), "opd-key-"));
  try {
    const source = join(root, "source");
    await createBatchSource(source);
    const format = "formats/01-standard.json";
    const groups = () => read(join(source, format)).membership.exceptionGroups;
    const before = groups();
    const setCode = "CSV1C";
    expect(before.filter((g) => g.setCode === setCode).length).toBeGreaterThan(1);
    const { file, ...card } = shards(source).find((s) =>
      s.prints.some((p) => p.setCode === setCode),
    );
    const template = card.prints.find((p) => p.setCode === setCode);
    for (const printId of ["cn:92001", "cn:92002"])
      card.prints.push({ ...template, printId, collectorNumber: printId.slice(3) });
    writeFileSync(file, JSON.stringify(card));
    const request = { source, format, "add-prints": "cn:92001", apply: true };
    await expect(sync(request)).rejects.toThrow(/Ambiguous/);
    const key = "test-new-batch";
    const keyed = { ...request, "source-key": key };
    await expect(sync(keyed)).rejects.toThrow(/source-uri/);
    const registered = { ...keyed, "source-uri": "urn:test:batch", "source-revision": "v1" };
    expect((await sync(registered)).addedPrints).toEqual(["cn:92001"]);
    expect(groups()).toEqual([...before, { setCode, source: key, printRanges: ["cn:92001"] }]);
    expect(read(join(source, "eligibility", "sources.json"))[key]).toEqual({
      uri: registered["source-uri"],
      revision: "v1",
    });
    await expect(sync({ ...registered, "source-revision": "v2" })).rejects.toThrow(/Conflicting/);
    await expect(sync({ ...registered, "source-uri": "urn:test:other" })).rejects.toThrow(
      /Conflicting/,
    );
    expect((await sync(registered)).changed).toEqual([]);
    await sync({ ...keyed, "add-prints": "cn:92002" });
    expect(groups()).toEqual([
      ...before,
      { setCode, source: key, printRanges: ["cn:92001..92002"] },
    ]);
    const lock = join(source, "authoring.lock.json");
    const drifted = read(lock);
    drifted.formats[0].playablePrints = "cn:20662";
    writeFileSync(lock, JSON.stringify(drifted));
    await expect(sync(registered)).rejects.toThrow(/Historical lock drift/);
    expect(read(lock)).toEqual(drifted);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("target print permission never authorizes unrelated drift", () => {
  const target = { id: "standard", playablePrints: "cn:1", rules: {}, membership: {} };
  const old = { formats: [target, { id: "other" }], rosters: [{ id: "preset" }] };
  const updated = { ...old, formats: [{ ...target, playablePrints: "cn:1..2" }, old.formats[1]] };
  protectHistory(old, updated, "standard", ["cn:2"]);
  for (const change of [
    { rosters: [] },
    { formats: [updated.formats[0]] },
    { formats: [{ ...target, playablePrints: "cn:1..3" }, old.formats[1]] },
  ]) {
    expect(() => protectHistory(old, { ...updated, ...change }, "standard", ["cn:2"])).toThrow(
      /Historical lock drift/,
    );
  }
});
test("greedy unlocks recompute after each choice and weight repeated tournament entries", () => {
  const result = coverage(
    [
      { cards: [1], weight: 2 },
      { cards: [2, 3], weight: 7 },
      { cards: [3], weight: 1 },
      { cards: [4], weight: 1 },
    ],
    new Set([1]),
    new Map([
      [1, "a"],
      [2, "b"],
      [3, "c"],
    ]),
    2,
  );
  expect(result).toMatchObject({
    total: 11,
    unmapped: 1,
    playable: 2,
    topMissing: [
      { id: 3, entries: 8 },
      { id: 2, entries: 7 },
    ],
    greedy: [
      { id: 3, unlocked: 1 },
      { id: 2, unlocked: 7, cumulative: 10 },
    ],
  });
});
