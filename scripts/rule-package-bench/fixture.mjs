import assert from "node:assert/strict";
import { createHash } from "node:crypto";

// These are synthetic capacity scenarios, not a forecast of legal combinations.
// Keep the actual retained identifiers, text, effects, presets and memberships intact.
export const tiers = ["real", "500", "2000", "9378"];
export const fullPrints = 21_696;
const fullDefinitions = 9_378;
export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function makeBody(document, tier) {
  const { schemaVersion, sha256: _digest, ...body } = structuredClone(document);
  assert.equal(schemaVersion, 2);
  assert(tiers.includes(tier), "unknown tier");
  if (tier === "real") return body;
  const definitionTarget = Number(tier);
  const printTarget = Math.round((definitionTarget * fullPrints) / fullDefinitions);
  const { formats, revisions, prints } = body;
  const source = revisions.slice();
  const sourcePrints = Map.groupBy(prints, (p) => p.gameplayId);
  const nextPrintId = 1_000_000_000;
  assert(prints.every((p) => p.printId < nextPrintId));
  assert.equal(new Set(source.map((r) => r.definition.gameplayId)).size, source.length);
  assert.equal(source.length, 189, "update workload explicitly if cn-multi-7.3-d changes");
  assert.equal(prints.length, 230);
  assert.equal(formats.length, 5);
  // Each historical scenario starts with a whole validated seed pool. Rolling
  // windows in the same family overlap; a clone is only placed in families
  // where its seed was admitted, so original evolution/placement anchors exist.
  const seeds = formats.slice();
  // Synthetic artifacts must never be mistaken for a tournament policy, even
  // if copied out of the benchmark temp directory. Preserve rule switches and
  // profile IDs used by the real presets; strip the actual date/mark metadata.
  for (const f of seeds) {
    f.name = "合成压力样本 · " + f.id;
    f.shortName = "合成压力样本";
    delete f.eraId;
    delete f.startsOn;
    delete f.legalMarks;
  }
  const byGameplay = Map.groupBy(
    seeds.flatMap((f, family) => f.effectiveDefinitions.map((r) => ({ family, id: r.gameplayId }))),
    (r) => r.id,
  );
  const rolling = seeds.map((f, family) =>
    Array.from({ length: 6 }, (_, time) => ({
      ...structuredClone(f),
      id: `era-scale-${family}-${time}`,
      name: `合成练习 ${family + 1} / ${time + 1}`,
      shortName: "合成练习",
    })),
  );
  const expanded = {
    id: "expanded",
    name: "合成全收录压力样本",
    playablePrintIds: prints.map((p) => p.printId),
    effectiveDefinitions: source.map(({ definition: { gameplayId, definitionId } }) => ({
      gameplayId,
      definitionId,
    })),
    unresolvedCombinations: [],
  };
  formats.push(...rolling.flat(), expanded);
  const entities = [];
  for (let i = 0; revisions.length < definitionTarget; i++) {
    // One cycle touches every seed definition (73 and 189 are coprime).
    const template = source[(i * 73) % source.length];
    const gameplayId = "SYN" + String(i).padStart(5, "0");
    const definitionId = gameplayId + ".v1";
    const revision = structuredClone(template);
    Object.assign(revision.definition, {
      gameplayId,
      definitionId,
      name: template.definition.name + " 样本" + i,
    });
    revisions.push(revision);
    const memberships = [expanded];
    const firstWindow = Math.floor(i / source.length) % 6;
    for (const { family } of byGameplay.get(template.definition.gameplayId)) {
      memberships.push(
        seeds[family],
        rolling[family][firstWindow],
        rolling[family][(firstWindow + 1) % 6],
      );
    }
    for (const f of memberships) f.effectiveDefinitions.push({ gameplayId, definitionId });
    entities.push({
      gameplayId,
      memberships,
      variants: sourcePrints.get(template.definition.gameplayId),
    });
  }
  for (let i = 0; prints.length < printTarget; i++) {
    const { gameplayId, memberships, variants } = entities[i % entities.length];
    const printId = nextPrintId + i;
    const p = variants[Math.floor(i / entities.length) % variants.length];
    const { productAliases: _aliases, ...copy } = structuredClone(p);
    prints.push({
      ...copy,
      gameplayId,
      printId,
      setCode: "SYNTHETIC",
      collectorNumber: "S" + i,
    });
    for (const f of memberships) f.playablePrintIds.push(printId);
  }
  body.version = "scale-synthetic-" + tier;
  revisions.sort((a, b) => cmp(a.definition.definitionId, b.definition.definitionId));
  prints.sort((a, b) => a.printId - b.printId);
  for (const f of formats) {
    f.playablePrintIds.sort((a, b) => a - b);
    f.effectiveDefinitions.sort((a, b) => cmp(a.gameplayId, b.gameplayId));
  }
  return body;
}

// A reference fixture encoder for trusted generated JSON, NOT a reader, validator
// or proposed relaxation of runtime limits. Sorting keys as text also handles
// integer-looking property names. Compare byte-for-byte to buildPackage on supported tiers.
export function canonicalFixture(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalFixture).join(",") + "]";
  return (
    "{" +
    Object.keys(value)
      .sort()
      .map((key) => JSON.stringify(key) + ":" + canonicalFixture(value[key]))
      .join(",") +
    "}"
  );
}

export function fixtureBytes(body) {
  const doc = { schemaVersion: 2, ...body };
  return Buffer.from(canonicalFixture({ ...doc, sha256: sha256(canonicalFixture(doc)) }));
}

export function shape(body) {
  const fields = {};
  const byCategory = {};
  const walk = (v) => {
    if (v === null || typeof v !== "object") return 1;
    let nodes = 1;
    for (const child of Object.values(v)) nodes += walk(child);
    return nodes;
  };
  for (const { definition: d } of body.revisions) {
    byCategory[d.category] = (byCategory[d.category] ?? 0) + 1;
    for (const field of ["attacks", "abilities", "effect"]) {
      fields[field] = (fields[field] ?? 0) + (d[field]?.length ?? 0);
    }
  }
  return {
    definitions: body.revisions.length,
    prints: body.prints.length,
    byCategory,
    topLevelSlots: fields,
    presets: body.presets.length,
    profiles: body.formats.length,
    documentNodes: walk(body) + 2,
    membershipRows: body.formats.reduce((sum, f) => sum + f.playablePrintIds.length, 0),
    bindingRows: body.formats.reduce((sum, f) => sum + f.effectiveDefinitions.length, 0),
  };
}

// Independent strict v2 per-format artifacts. Comparing memory after loading ONE
// format trades off later format switches and duplicate storage; not production code.
export function singleProfile(body, f) {
  const printIds = new Set(f.playablePrintIds);
  const revisions = new Set(f.effectiveDefinitions.map((r) => r.definitionId));
  return {
    version: body.version,
    formats: [f],
    prints: body.prints.filter((p) => printIds.has(p.printId)),
    revisions: body.revisions.filter((r) => revisions.has(r.definition.definitionId)),
    presets: body.presets.filter((p) => p.format === f.id),
  };
}
