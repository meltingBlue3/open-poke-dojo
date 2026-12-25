import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { canonicalFixture, sha256 } from "./fixture.mjs";

const digest = (v) => sha256(canonicalFixture(v));
const orderedIds = (ids) => [...ids].sort((a, b) => a - b);
const by = (rows, key) => new Map(rows.map((r) => [key(r), r]));
const hashRows = () => createHash("sha256");

function row(hash, member, definition, face) {
  assert(member && definition && face, "member lost its effective definition or face");
  hash.update(canonicalFixture([member, definition, face]) + "\n");
}

function rulesFor(packageRules, f) {
  return {
    ...packageRules,
    format: f.id,
    firstTurn: f.firstTurn ?? { attack: false, supporter: false },
    ...(f.toolsAreItems ? { toolsAreItems: true } : {}),
  };
}

function metadata(f) {
  const keys = ["id", "name", "shortName", "eraId", "startsOn", "legalMarks", "toolsAreItems"];
  return Object.fromEntries(keys.filter((k) => Object.hasOwn(f, k)).map((k) => [k, f[k]]));
}

async function materialEvidence(presets, access) {
  const { expandDeck } = await import("../../packages/cards/dist/index.js");
  const { materialize } = await import("../../packages/rules/dist/index.js");
  return presets.map((p) => {
    const roster = expandDeck(p.cards);
    const material = materialize(access.contentFor(roster), access.rules, { A: roster, B: roster });
    assert(material, "preset cannot start: " + p.id);
    return { preset: p.id, materialSha256: digest(material) };
  });
}

// Independent trusted-fixture oracle. Walk the raw selected binding and print
// registries; do not use either candidate reader. The shared public face
// function is the projection contract, not a second source of card text.
export async function sourceEvidence(body) {
  const { cardFace, packageRules } = await import("../../packages/cards/dist/index.js");
  const prints = by(body.prints, (p) => p.printId);
  const definitions = by(body.revisions, (r) => r.definition.definitionId);
  const profiles = [];
  for (const f of body.formats) {
    const ids = orderedIds(f.playablePrintIds);
    const bindings = by(f.effectiveDefinitions, (b) => b.gameplayId);
    const hash = hashRows();
    const material = {
      version: body.version,
      prints: {},
      definitions: {},
      unresolvedCombinations: f.unresolvedCombinations,
    };
    for (const id of ids) {
      const p = prints.get(id);
      const r = definitions.get(bindings.get(p.gameplayId).definitionId);
      const member = { printId: id, gameplayId: p.gameplayId, formats: [f.id] };
      material.prints[id] = member;
      material.definitions[p.gameplayId] = r.definition;
      const effectivePrint = r.face ? { ...p, text: r.face.text, slotText: r.face.slotText } : p;
      row(hash, member, r.definition, cardFace(r.definition, effectivePrint, [f.id]));
    }
    const presets = body.presets.filter((p) => p.format === f.id);
    const rules = rulesFor(packageRules, f);
    profiles.push({
      format: f.id,
      metaSha256: digest(metadata(f)),
      rulesSha256: digest(rules),
      members: ids.length,
      membersSha256: digest(ids),
      rowsSha256: hash.digest("hex"),
      presetsSha256: digest(presets),
      presetMaterials: await materialEvidence(presets, { rules, contentFor: () => material }),
      // One denied real or synthetic print from a different profile, if any.
      foreignPrint:
        body.prints.find((p) => !Object.hasOwn(material.prints, p.printId))?.printId ?? null,
    });
  }
  return { version: body.version, presetsSha256: digest(body.presets), profiles };
}

// Wrap strict readers without touching their catalog getter (which would
// eagerly project an entire format). The indexed adapter uses the real runtime.
export function legacyAccess(pkg) {
  return {
    formats: pkg.formats,
    version: pkg.version,
    formatMeta: pkg.formatMeta,
    presets: pkg.presets,
    accessProfile(format) {
      const p = pkg.profiles[format];
      assert(p);
      const hasPrint = (id) => Object.hasOwn(p.content.prints, id);
      return {
        rules: p.rules,
        hasPrint,
        membership: () => hasPrint,
        face: (id) => (p.face ? p.face(id) : p.catalog[id]),
        ids: () => Object.keys(p.content.prints).map(Number),
        contentFor: () => p.content,
      };
    },
  };
}

export function verifyRegistry(registry, oracle) {
  assert.equal(registry.version, oracle.version);
  assert.deepEqual(
    registry.formats,
    oracle.profiles.map((p) => p.format),
  );
  assert.equal(digest(registry.presets), oracle.presetsSha256);
}

export async function verifyProfile(registry, expected) {
  const start = performance.now();
  const p = registry.accessProfile(expected.format);
  const member = p.membership();
  const selectMs = performance.now() - start;
  const verifyStart = performance.now();
  assert.equal(digest(registry.formatMeta[expected.format]), expected.metaSha256);
  assert.equal(digest(p.rules), expected.rulesSha256);
  const ids = orderedIds(p.ids());
  assert.equal(ids.length, expected.members);
  assert.equal(digest(ids), expected.membersSha256);
  const hash = hashRows();
  // Materialization is bounded to at most 120 unique print IDs (two rosters).
  // The batch check visits the full registry without requesting a giant bundle.
  for (let start = 0; start < ids.length; start += 120) {
    const batch = ids.slice(start, start + 120);
    const c = p.contentFor(batch);
    assert.equal(c.version, registry.version);
    for (const id of batch) {
      assert(member(id));
      assert(p.hasPrint(id));
      const item = c.prints[id];
      row(hash, item, c.definitions[item?.gameplayId], p.face(id));
    }
  }
  assert.equal(hash.digest("hex"), expected.rowsSha256);
  for (const denied of [Number.MAX_SAFE_INTEGER, expected.foreignPrint].filter(
    (id) => id !== null,
  )) {
    assert(!member(denied));
    assert(!p.hasPrint(denied));
    assert.equal(p.face(denied), undefined);
    assert(!Object.hasOwn(p.contentFor([denied]).prints, denied));
  }
  const presets = registry.presets.filter((p) => p.format === expected.format);
  assert.equal(digest(presets), expected.presetsSha256);
  assert.deepEqual(await materialEvidence(presets, p), expected.presetMaterials);
  return {
    format: expected.format,
    memberCount: ids.length,
    rowsSha256: expected.rowsSha256,
    verifiedPresets: presets.length,
    selectMs,
    verifyMs: performance.now() - verifyStart,
  };
}
