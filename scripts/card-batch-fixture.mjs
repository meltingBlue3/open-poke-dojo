import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { dump } from "./card-batch-io.mjs";
import { refresh } from "./card-batch-sync.mjs";

export async function createBatchSource(source, gameplayId = "P163") {
  const save = (file, value) => dump(join(source, file), value);
  mkdirSync(join(source, "presets"), { recursive: true });
  save("release.json", { version: "batch-test" });
  save("eligibility/facts.json", []);
  save("eligibility/policies.json", []);
  save("eligibility/sources.json", {
    first: { uri: "urn:test:first", revision: "v1" },
    second: { uri: "urn:test:second", revision: "v1" },
  });
  const definition = {
    gameplayId,
    definitionId: gameplayId + ".v1",
    name: "咕咕",
    category: "pokemon",
    basic: true,
    stage: "basic",
    hp: 60,
    attribute: 11,
    retreat: 1,
    weakness: null,
    resistance: null,
    abilities: [],
    attacks: [{ id: "D1", name: "撞击", cost: [11], damage: 20 }],
  };
  const prints = ["cn:20662", "cn:20666", "cn:20667"].map((printId, i) => ({
    printId,
    gameplayId: definition.gameplayId,
    setCode: i === 0 ? "CSVM0" : "CSV1C",
    collectorNumber: printId.slice(3),
  }));
  save("cards/" + gameplayId + ".json", { prints, revisions: [{ definition }] });
  save("reviewed-definitions.json", [definition.definitionId]);
  save("formats/01-standard.json", {
    id: "standard",
    name: "标准赛制",
    shortName: "标准",
    eraId: "CSV10.5C+CSV10.6C",
    startsOn: "2026-11-06",
    legalMarks: ["G", "H", "I", "J"],
    unresolvedCombinations: [],
    membership: {
      kind: "reviewed-practice",
      policyId: "batch-test",
      revision: "v1",
      asOf: "2026-12-28",
      note: "Batch sync test",
      rosters: [],
      exceptionGroups: prints.map(({ printId, setCode }, i) => ({
        setCode,
        source: i === 2 ? "second" : "first",
        printRanges: [String(printId)],
      })),
    },
  });
  await refresh(source);
}
