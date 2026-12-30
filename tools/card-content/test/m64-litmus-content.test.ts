import { comparePrintId } from "@open-poke-dojo/cards/print-id";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { buildPackage, readPackage } from "@open-poke-dojo/cards";
import { createMatch, findScriptResolutionErrors, splitMixSeed } from "@open-poke-dojo/engine";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { DEFAULT_RULE_SCRIPTS, materialize } from "@open-poke-dojo/rules";
import { authoringInput } from "../src/authoring.js";
import { sha256 } from "../src/hash.js";
import { deriveMembership } from "../src/membership.js";
import { deck } from "./batch-fixture.js";

const source = fileURLToPath(new URL("../../../content/source", import.meta.url));
const authored = deriveMembership(authoringInput(source), false);
const release = readPackage(buildPackage(authored.body, sha256), sha256);
const format = "era-m6-litmus-practice";
const profile = release.profiles[format]!;

test("M6.4b litmus cards compile, pass script & bundle audit, and admit strict cross-era rosters", () => {
  expect(Object.keys(profile.content.prints).sort(comparePrintId)).toEqual([
    "cn:2446",
    "cn:3455",
    "cn:10331",
    "cn:15638",
    "cn:16129",
    "cn:21849",
  ]);
  expect(findScriptResolutionErrors(profile.content, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  expect(auditContentBundle(profile.content, profile.catalog, [], profile.rules)).toEqual({
    ok: true,
    errors: [],
    blockedPairs: [],
  });
  const rosters = {
    A: deck(["cn:15638", "cn:10331", "cn:3455"], [], "cn:21849"),
    B: deck(["cn:2446", "cn:3455"], [], "cn:16129"),
  };
  const admitted = materialize(profile.content, profile.rules, rosters, DEFAULT_RULE_SCRIPTS);
  expect(admitted).not.toBeNull();
  const opened = createMatch(
    {
      matchId: "m64-litmus",
      content: admitted!.content,
      rules: admitted!.rules,
      decks: admitted!.rosters,
      random: { version: "xoshiro128ss-v1", seed: splitMixSeed(64) },
    },
    DEFAULT_RULE_SCRIPTS,
  );
  expect(opened.status).toBe("candidate");
});
