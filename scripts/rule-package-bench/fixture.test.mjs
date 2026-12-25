import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildPackage, readPackage } from "../../packages/cards/dist/index.js";
import { auditContentBundle } from "../../tools/rule-audit/dist/index.js";
import { makeBody, fixtureBytes, fullPrints, shape, sha256, singleProfile } from "./fixture.mjs";
import {
  sourceEvidence,
  legacyAccess,
  verifyRegistry,
  verifyProfile,
} from "./profile-evidence.mjs";

const raw = readFileSync(new URL("../../content/packages/cn-multi-7.3-d.json", import.meta.url));
const seed = JSON.parse(raw);
test("real D exact golden; generated fixture compiles and preserves all five original deck pools", () => {
  assert(raw.equals(fixtureBytes(makeBody(seed, "real"))));
  const body = makeBody(seed, "500");
  assert.deepEqual(body.presets, seed.presets);
  assert(fixtureBytes(body).equals(fixtureBytes(makeBody(seed, "500"))));
  const compiled = buildPackage(body, sha256);
  assert(fixtureBytes(body).equals(compiled));
  const pkg = readPackage(compiled, sha256);
  for (const f of seed.formats) {
    const changed = body.formats.find((r) => r.id === f.id);
    const oldIds = new Set(seed.prints.map((p) => p.printId));
    const seedGameplay = new Set(seed.revisions.map((r) => r.definition.gameplayId));
    assert.deepEqual(
      changed.playablePrintIds.filter((id) => oldIds.has(id)),
      f.playablePrintIds,
    );
    assert.deepEqual(
      changed.effectiveDefinitions.filter((r) => seedGameplay.has(r.gameplayId)),
      f.effectiveDefinitions,
    );
  }
  for (const f of body.formats) {
    const p = pkg.profiles[f.id];
    const decks = pkg.presets.filter((d) => d.format === f.id);
    const audit = auditContentBundle(p.content, p.catalog, decks, p.rules);
    assert(audit.ok, f.id + ": " + audit.errors.join(";"));
  }
  const adpz = body.formats.find((f) => f.id === "era-blacephalon-adpz-abcd");
  const selected = singleProfile(body, adpz);
  assert.deepEqual(
    readPackage(buildPackage(selected, sha256), sha256).profiles[adpz.id].content,
    pkg.profiles[adpz.id].content,
  );
});
test("full capacity fixture has all stress profiles, canonical memberships and distinct IDs", () => {
  const body = makeBody(seed, "9378"),
    s = shape(body);
  assert.equal(s.definitions, 9378);
  assert.equal(s.prints, fullPrints);
  assert.equal(new Set(body.prints.map((p) => p.printId)).size, s.prints);
  assert.equal(new Set(body.revisions.map((r) => r.definition.definitionId)).size, s.definitions);
  assert.equal(s.profiles, 36);
  for (const f of body.formats) {
    assert.match(f.name, /^合成/u);
    assert(!f.legalMarks && !f.startsOn && !f.eraId);
  }
  const clones = body.prints.filter((p) => p.gameplayId.startsWith("SYN"));
  assert.equal(clones.length, s.prints - seed.prints.length);
  assert(
    clones.every(
      (p) => p.printId >= 1_000_000_000 && p.setCode === "SYNTHETIC" && !p.productAliases,
    ),
  );
  assert.equal(body.formats.find((f) => f.id === "expanded").playablePrintIds.length, s.prints);
  assert.equal(
    body.formats.find((f) => f.id === "expanded").effectiveDefinitions.length,
    s.definitions,
  );
  assert.equal(s.membershipRows, 103006);
  assert.equal(s.bindingRows, 44999);
});

test("independent all-profile oracle verifies real presets and detects wrong bindings or faces", async () => {
  const body = makeBody(seed, "real");
  const oracle = await sourceEvidence(body);
  const provider = legacyAccess(readPackage(fixtureBytes(body), sha256));
  verifyRegistry(provider, oracle);
  for (const f of oracle.profiles) await verifyProfile(provider, f);
  const wrongFace = {
    ...provider,
    accessProfile(id) {
      const p = provider.accessProfile(id);
      return {
        ...p,
        face(id) {
          const f = p.face(id);
          return f && { ...f, name: f.name + " tampered" };
        },
      };
    },
  };
  await assert.rejects(verifyProfile(wrongFace, oracle.profiles[0]), { name: "AssertionError" });
});
