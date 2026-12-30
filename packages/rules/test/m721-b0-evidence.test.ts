import { test, expect } from "vitest";
import { assertFrozenSourceEvidence, frozenSource } from "./helpers/frozen-source-evidence.js";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { fileURLToPath } from "node:url";

const ids = ["cn:16870", "cn:16908", "cn:16936", "cn:19337"];
test.skipIf(!frozenSource)("B0 uses unmodified source rows before face review", () => {
  assertFrozenSourceEvidence([
    { unique: ids, sha: "7858aa012d1a470057e4c8dce30fde2da353c5638c27e84b4ee225a0d2c56e08" },
  ]);
});
test("B0 reuses the reviewed Standard gameplay identities", () => {
  const { body } = deriveMembership(
    authoringInput(fileURLToPath(new URL("../../../content/source/", import.meta.url))),
  );
  const prints = new Map(body.prints.map((p) => [p.printId, p.gameplayId]));
  const standard = body.formats.find((f) => f.id === "standard")!;
  for (const [i, id] of ids.entries()) {
    expect(standard.playablePrintIds).toContain(id);
    expect(prints.get(id)).toBe(prints.get(["cn:15629", "cn:15652", "cn:14732", "cn:14732"][i]!));
  }
});
