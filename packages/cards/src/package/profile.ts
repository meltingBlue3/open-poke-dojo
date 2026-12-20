import { ENGINE_VERSION } from "@open-poke-dojo/engine";
import { canonicalBytes, type Sha256 } from "./codec.js";
import {
  ExecutionSchema,
  type ExecutionManifest,
  type Ledger,
  type Plan,
  type Scope,
  type SourcePrint,
} from "./schema.js";

type RecordEntry = Ledger["records"][number];
type Definition = ExecutionManifest["definitions"][number];
export function compareId(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}
export function caseKey(
  c: Pick<Plan["cases"][number], "caseId" | "scope" | "branch" | "expectedRevision">,
) {
  return [c.caseId, c.branch, c.scope, c.expectedRevision].join("\0");
}

function ordered<T extends number | string>(items: T[], name: string) {
  if (items.some((x, i) => i > 0 && items[i - 1]! >= x))
    throw Error("Duplicate or unsorted " + name);
}
function unique(items: (string | number)[], name: string) {
  if (new Set(items).size !== items.length) throw Error("Duplicate " + name);
}

// Independent SHA-256 anchors of [name, exact member, raw field, public wording].
// One spelling is the frozen 09 projection, the other includes the original
// separator and general item sentence from the spec 13 source. Neither is
// supplied by the authoring file. Changes require a new reviewed profile.
const reviewedSearch = {
  fixture: "beb597f96c4a97f4e7b991ca2baf4229291b96c4fea0a7d7ed07106c104dcfa3",
  confirmed: "61bed4564207ec252150382a08e6a2a886f00323d4cc36b3c8d8d3c6046b14e2",
};
export function verifyStarterWording(
  s: SourcePrint,
  kind: Ledger["origin"]["kind"],
  sha256: Sha256,
) {
  if (
    s.facts.kind === "discard_search" &&
    sha256(canonicalBytes([s.name, s.memberId, s.rawText, s.facts.text])) !== reviewedSearch[kind]
  )
    throw Error(
      "UNSUPPORTED_SEMANTIC: " + s.slotKey + " expected T0297.2 and its reviewed wording",
    );
}

const sixTurns = [["CP24", "six-turns"]] as const;
const requiredBranches = {
  basic_attack: sixTurns,
  basic_energy: sixTurns,
  discard_search: [
    ["CP19", "insufficient"],
    ["CP20", "resume"],
    ["CP21", "take-none"],
    ["CP21", "take-one"],
    ["CP22", "hidden-pair"],
    ["CP23", "external-check"],
  ],
} as const;

// A v1 worksheet describes exactly one native slot. Explicitly reject any
// expansion that would need merging, a second entry or shared quota logic.
function verifySource(
  { source: s, entry: e }: RecordEntry,
  kind: Ledger["origin"]["kind"],
  sha256: Sha256,
) {
  verifyStarterWording(s, kind, sha256);
  const at = s.slotKey + " expected " + s.memberId;
  if (
    s.printId !== e.printId ||
    e.slotKey !== s.slotKey ||
    s.memberId !== e.memberId ||
    s.facts.kind !== e.template ||
    sha256(canonicalBytes(s)) !== e.sourceRecordSha256
  )
    throw Error("Source mismatch: " + at);
  const [slotKind, path, member] = {
    basic_attack: ["D", "detail.abilityItemList[1]", /^D\d+$/u],
    basic_energy: ["B", "detail.energyType", /^B\d+$/u],
    discard_search: ["T", "detail.ruleText", /^T\d+(?:\.\d+)?$/u],
  }[e.template] as [string, string, RegExp];
  if (
    s.slotKey !== s.printId + ":" + slotKind + ":1" ||
    s.sourceFieldPath !== path ||
    !member.test(s.memberId)
  )
    throw Error("Slot mismatch: " + at);
  if (
    (s.facts.kind === "basic_attack" && !/^(?:none)?$/iu.test(s.rawText ?? "")) ||
    (s.facts.kind === "basic_energy" && !!s.rawText)
  )
    throw Error("UNSUPPORTED_SEMANTIC: " + at);
}

function checkPlan(ledger: Ledger, scope: Scope, plan: Plan) {
  ordered(scope.modes, "modes");
  ordered(plan.cases.map(caseKey), "case");
  const records = new Map(ledger.records.map((r) => [r.source.printId, r]));
  const covered = new Set<string>();
  const branches = new Set<string>();
  for (const c of plan.cases) {
    if (!scope.modes.includes(c.scope)) throw Error("Uncovered mode: " + caseKey(c));
    ordered(c.observers, "observers");
    ordered(c.assertions, "assertions");
    ordered(c.blockedPrints, "blocked prints");
    for (const p of c.blockedPrints) {
      if (!records.get(p)?.entry.caseIds.includes(c.caseId))
        throw Error("Dangling plan print: " + p);
      covered.add([p, c.caseId, c.scope].join("/"));
      branches.add(p + "/" + caseKey(c));
    }
  }
  for (const { entry } of ledger.records) {
    ordered(entry.caseIds, "case reference");
    for (const [caseId, branch] of requiredBranches[entry.template]) {
      for (const mode of scope.modes) {
        const key = caseKey({ caseId, branch, scope: mode, expectedRevision: "spec10.v1" });
        if (!branches.has(entry.printId + "/" + key))
          throw Error(
            "Missing required branch: " + entry.slotKey + " " + key.replaceAll("\0", "/"),
          );
      }
    }
    for (const id of entry.caseIds)
      for (const mode of scope.modes)
        if (!covered.has([entry.printId, id, mode].join("/")))
          throw Error("Missing plan coverage: " + entry.slotKey + " " + id + " " + mode);
  }
}

function expand(source: SourcePrint, slotId: string): Definition["rule"] {
  const f = source.facts;
  switch (f.kind) {
    case "basic_energy":
      return { category: "energy", basic: true, provides: [f.attribute] };
    case "basic_attack":
      return {
        category: "pokemon",
        basic: true,
        stage: "basic",
        hp: f.hp,
        attribute: f.attribute,
        weakness: f.weakness,
        resistance: f.resistance,
        retreat: f.retreat,
        abilities: [],
        attacks: [{ id: slotId, name: f.attackName, cost: f.cost, damage: f.damage }],
      };
    case "discard_search":
      return {
        category: "trainer",
        subtype: "item",
        requires: "deck",
        effect: [
          { kind: "pay_discard_cost", count: 2 },
          { kind: "search_deck", max: 1, filter: "pokemon", reveal: true },
          { kind: "shuffle_deck" },
          { kind: "dispose_in_use" },
        ],
      };
  }
}

const steps = {
  basic_energy: ["provide"],
  basic_attack: ["declare", "damage"],
  discard_search: ["declare", "pay", "search", "shuffle", "finish"],
};
const capabilities = {
  basic_energy: ["energy.basic"],
  basic_attack: ["attack.numeric", "cost.energy"],
  discard_search: [
    "cost.discard",
    "deck.search_private",
    "deck.shuffle",
    "item.finish",
    "reveal.chosen",
  ],
};

/** Shared, closed v1 mapping used both to build and to reject an execution
 * document which no longer corresponds to its reviewed source records. */
export function deriveExecution(
  ledger: Ledger,
  scope: Scope,
  plan: Plan,
  sha256: Sha256,
): ExecutionManifest {
  const { records } = ledger;
  ordered(
    records.map((r) => r.source.printId),
    "print",
  );
  unique(
    records.map((r) => r.source.name),
    "name (requires a reviewed merge)",
  );
  for (const key of [
    "gameplayId",
    "definitionId",
    "slotId",
    "callSiteId",
    "restrictionGroupId",
  ] as const)
    unique(
      records.map((r) => r.entry[key]),
      key,
    );
  checkPlan(ledger, scope, plan);
  const definitions: Definition[] = [],
    prints: ExecutionManifest["prints"] = [],
    restrictions: ExecutionManifest["restrictions"] = [],
    dependencies: ExecutionManifest["dependencies"] = [];
  for (const record of records) {
    verifySource(record, ledger.origin.kind, sha256);
    const { entry, source } = record;
    const {
      printId,
      gameplayId,
      definitionId,
      definitionRevision,
      slotId,
      slotRevision,
      callSiteId,
      restrictionGroupId,
      template,
    } = entry;
    const rule = expand(source, slotId);
    const positions = steps[template].map((stepId, i) => ({
      stepId,
      branch: "root" as const,
      nodeIndex: rule.category === "trainer" && i > 0 ? i - 1 : null,
    }));
    prints.push({
      printId,
      gameplayId,
      definitionId,
      definitionRevision,
      restrictionGroupId,
      name: source.name,
      category: rule.category,
      publicText: source.facts.kind === "discard_search" ? source.facts.text : null,
    });
    definitions.push({
      gameplayId,
      definitionId,
      definitionRevision,
      slotId,
      slotRevision,
      callSiteId,
      positions,
      origin: "native",
      rule,
      grants: [],
      borrowable: [],
      rewrites: [],
    });
    restrictions.push({
      restrictionGroupId,
      unit: "card",
      subject: "deck",
      limit: rule.category === "energy" ? null : 4,
    });
    for (const capability of capabilities[template]) dependencies.push({ slotId, capability });
  }
  definitions.sort((a, b) => compareId(a.definitionId, b.definitionId));
  restrictions.sort((a, b) => compareId(a.restrictionGroupId, b.restrictionGroupId));
  dependencies.sort(
    (a, b) => compareId(a.slotId, b.slotId) || compareId(a.capability, b.capability),
  );
  return ExecutionSchema.parse({
    schemaVersion: "execution.v1",
    catalogNamespace: ledger.origin.catalogNamespace,
    scope,
    compatibility: starterCompatibility(dependencies),
    rules: {
      version: scope.rulesetVersion,
      deckSize: 60,
      prizeCount: 6,
      benchSize: 5,
      copyLimit: 4,
      format: scope.format,
    },
    prints,
    definitions,
    restrictions,
    dependencies,
    excludedCombinations: [],
  });
}

export function starterCompatibility(dependencies: ExecutionManifest["dependencies"]) {
  return {
    engineVersion: ENGINE_VERSION,
    stateSchemaVersion: "4",
    rngVersion: "xoshiro128ss-v1",
    protocolVersion: "1",
    projectionVersion: "1",
    replayVersion: "1",
    positionVersion: "1",
    capabilities: [...new Set(dependencies.map((d) => d.capability))].sort(),
  };
}
