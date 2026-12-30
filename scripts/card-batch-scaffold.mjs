import { isCardPrintId } from "../packages/cards/dist/print-id.js";
import { existsSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import {
  cli,
  options,
  sourcePath,
  rows,
  shards,
  read,
  csv,
  formatted,
  guardReports,
  write,
} from "./card-batch-io.mjs";
import { readSilver, silverRecords } from "./card-batch-silver.mjs";
import { parseRow, signature, printFor, cost } from "./card-batch-facts.mjs";
import { abilityTemplate, attackTemplate } from "./card-batch-templates.mjs";
import { freezeRawRecord } from "../tools/card-import/dist/snapshot-record.js";
import { cleanSinglePrint } from "../tools/card-import/dist/cleaning.js";
import { packageBodySchema } from "../packages/cards/dist/index.js";
const schema = packageBodySchema.pick({ prints: true, revisions: true });
const tags = {
  R01: "GX",
  R02: "V",
  R03: "VMAX",
  R04: "VSTAR",
  R05: "V-UNION",
  R06: "tag_team",
  R07: "ex",
  R08: "radiant",
  R09: "prism_star",
  R10: "tera",
  R11: "ancient",
  R12: "future",
  R13: "ace_spec",
};
function ids(v) {
  if (Boolean(v.ids) === Boolean(v.manifest)) throw Error("Choose --ids or --manifest");
  const m = v.ids ? csv(v.ids) : read(v.manifest);
  const items = Array.isArray(m) ? m : m.items;
  if (!Array.isArray(items) || !items.length) throw Error("Empty or invalid manifest");
  const result = items.map((x) => x?.printId ?? x);
  if (result.some((x) => !isCardPrintId(x)) || new Set(result).size !== result.length)
    throw Error("Invalid or duplicate print IDs");
  return result;
}
function evolve(r, defs) {
  // The WishLab detail normally carries stage but not the pre-evolution name.
  if (typeof r.d.evolvesFrom === "string" && r.d.evolvesFrom.trim()) return r.d.evolvesFrom;
  const names = new Set(
    defs
      .filter((d) => d.name === r.name && d.stage === r.facts.stage)
      .map((d) => d.evolvesFrom)
      .filter(Boolean),
  );
  return names.size === 1 ? [...names][0] : null;
}
function lookupSlots() {
  const data = read(resolve("docs/specs/battle-rules/data/09-rule-coverage.json"));
  const slots = new Map([...data.rows, ...data.noText].map((s) => [s.id, s]));
  return new Map(
    data.printIndex.map(([id, , , ids]) => [
      id,
      {
        attacks: ids.filter((x) => /^[DE]\d/u.test(x)).map((x) => slots.get(x)),
        abilities: ids.filter((x) => /^F\d/u.test(x)).map((x) => slots.get(x)),
      },
    ]),
  );
}
// Coverage merges ASCII and full-width commas. Keep the individual print verbatim.
const slotTextKey = (text) => text?.replaceAll("，", ",");
function ruleEvidence(r, todo) {
  if (r.canonicalId) {
    if (r.provisional) todo.push("unreviewed Silver identity");
    if (
      r.d.skills.length ||
      r.ruleTags.some((tag) => !["ex", "tera", "ancient", "future"].includes(tag))
    )
      todo.push("special class requires review");
    return r.ruleTags;
  }
  const sh = cleanSinglePrint(freezeRawRecord(r.reviewedRaw ?? r.raw));
  const why = sh.findings.filter((f) => f.severity === "blocking_print").map((f) => f.code);
  todo.push(...why);
  const ruleTags = sh.ruleSignals.map((s) => tags[s.id] ?? "TODO_MANUAL");
  if (ruleTags.includes("TODO_MANUAL") || r.d.skills?.length) todo.push("unhandled rule or power");
  if (r.d.specialCard?.split(",").includes("6") && !ruleTags.includes("tera"))
    ruleTags.push("tera");
  if (
    !["", "6", "7", "8", "9"].includes(r.d.specialCard ?? "") ||
    (r.d.pokemonType && r.d.pokemonType !== "11")
  )
    todo.push("special class requires review");
  return ruleTags;
}
function draftDefinition(r, gid, defs, todo) {
  if (!r.valid || !r.number) todo.push("missing identity/collector number");
  const ruleTags = ruleEvidence(r, todo);
  if (
    r.category !== "pokemon" ||
    r.d.ruleText ||
    (r.d.featureFlag === "1") !== !!r.features.length ||
    !r.attacks.length
  )
    todo.push("manual card-level rule");
  const def = {
    gameplayId: gid,
    definitionId: gid + ".v1",
    name: r.name,
    category: r.category,
    ...r.facts,
    basic: r.facts.stage === "basic",
    ruleTags,
    prizes: ruleTags.includes("ex") ? 2 : 1,
    abilities: [],
    attacks: [],
  };
  if (!def.basic) {
    def.evolvesFrom = evolve(r, defs);
    if (!def.evolvesFrom) todo.push("unverified evolvesFrom");
  }
  if (def.stage === "stage2" && def.evolvesFrom) {
    const bases = new Set(
      defs
        .filter((d) => d.stage === "stage1" && d.name === def.evolvesFrom && d.evolvesFrom)
        .map((d) => d.evolvesFrom),
    );
    if (bases.size === 1) def.skipFrom = [...bases][0];
    else todo.push("unverified skipFrom");
  }
  return def;
}
function draftAbilities(r, slots, def, slotText, todo) {
  for (const [i, a] of r.features.entries()) {
    const t = abilityTemplate(a),
      pinned = slots?.abilities[i];
    if (!t || !pinned || pinned.n !== a.featureName || pinned.t !== a.featureDesc) {
      todo.push("ability[" + i + "]: " + a.featureName);
      continue;
    }
    def.abilities.push({ id: pinned.id, name: a.featureName, ...t.fields });
    slotText[pinned.id] = r.rawSlots?.cardFeatureItemList?.[i]?.featureDesc ?? a.featureDesc;
  }
}
function draftAttacks(r, slots, def, slotText, todo) {
  for (const [i, a] of r.attacks.entries()) {
    const t = attackTemplate(a),
      pinned = slots?.attacks[i],
      aligned =
        pinned &&
        pinned.n === a.abilityName &&
        pinned.cost === a.abilityCost &&
        pinned.dmg === a.abilityDamage &&
        slotTextKey(pinned.t ?? pinned.sentinel) === slotTextKey(a.abilityText),
      id = aligned ? pinned.id : "atk." + r.id.replace(":", ".") + "." + i;
    if (!t) todo.push("attack[" + i + "]: " + a.abilityName);
    def.attacks.push({
      id,
      name: a.abilityName,
      cost: cost(a.abilityCost),
      ...(t?.fields ?? { TODO_MANUAL: a.abilityText }),
    });
    const text = r.rawSlots?.abilityItemList?.[i]?.abilityText ?? a.abilityText;
    if (text && text !== "none") slotText[id] = text;
  }
}
function candidate(r, gid, defs, catalog) {
  const todo = [],
    slotText = {};
  const def = draftDefinition(r, gid, defs, todo),
    slots = catalog.get(r.id);
  draftAbilities(r, slots, def, slotText, todo);
  draftAttacks(r, slots, def, slotText, todo);
  const draft = { prints: [printFor(r, gid, slotText)], revisions: [{ definition: def }] };
  const checked = schema.safeParse(draft);
  if (!checked.success)
    todo.push(...checked.error.issues.map((x) => x.path.join(".") + ": " + x.message));
  return todo.length
    ? {
        TODO_MANUAL: [...new Set(todo)],
        evidence: {
          ...(r.canonicalId
            ? { source_row_sha256: r.sourceRowSha256, rawSlots: r.rawSlots, rawText: r.rawText }
            : {}),
          attacks: r.attacks,
          features: r.features,
          skills: r.d.skills,
          ruleText: r.d.ruleText,
        },
        draft,
      }
    : draft;
}
function skeleton(path, entries) {
  const module = relative(
    dirname(resolve(path)),
    resolve("packages/rules/test/table-scenarios.js"),
  ).replaceAll("\\", "/");
  const imp = module.startsWith(".") ? module : "./" + module;
  const ts = /\.[cm]?ts$/u.test(path);
  const hdr =
    'import { test } from "vitest";\nimport { runCardScenario' +
    (ts ? ", type CardScenarioSpec" : "") +
    " } from " +
    JSON.stringify(imp) +
    ";\n\n";
  const type = ts
    ? ": Array<{ printId: string; name: string; scenario: CardScenarioSpec | null }>"
    : "";
  const rows = entries.map((x) => ({
    printId: x.printId,
    name: x.gid + " " + x.name,
    scenario: null,
  }));
  return (
    hdr +
    "// Replace each null with a real starting position, steps and assertions.\nconst cases" +
    type +
    " = " +
    JSON.stringify(rows, null, 2) +
    ';\n\nfor (const { printId, name, scenario } of cases) {\n  const label = name + " (print " + printId + ")";\n  if (scenario) test(label, () => { runCardScenario(scenario); });\n  else test.todo(label);\n}\n'
  );
}
const identityKey = (r) => r.canonicalId ?? signature(r);
function assignGameplay(sourceCards, byId) {
  const occupied = new Map(
    sourceCards.map((s) => [
      s.revisions[0].definition.gameplayId,
      s.prints
        .map((p) => byId.get(p.printId))
        .filter(Boolean)
        .map(identityKey),
    ]),
  );
  const baseline = new Map(),
    owners = new Map();
  for (const r of byId.values()) if (!baseline.has(r.gid)) baseline.set(r.gid, identityKey(r));
  for (const [gid, sigs] of occupied) for (const sig of sigs) owners.set(sig, gid);
  return (r) => {
    const { id } = r;
    if (r.canonicalId && !r.provisional) return r.canonicalId;
    if (typeof r.gid !== "string" || !/^[a-zA-Z0-9_-]+$/u.test(r.gid))
      throw Error("Unsafe source identity: " + id);
    // A provisional can only emit a manual draft, never invent a dotted formal ID.
    if (r.provisional) return r.gid;
    const sig = identityKey(r);
    const base = occupied.get(r.gid) ?? [baseline.get(r.gid)];
    const gid =
      r.legacyId ??
      owners.get(sig) ??
      (base.includes(sig)
        ? r.gid
        : r.gid + "." + (r.id.startsWith("cn:") ? r.id.slice(3) : r.id.replace(":", ".")));
    if (!/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/u.test(gid) || gid.startsWith("PROV-"))
      throw Error("Unsafe gameplay identity: " + id);
    owners.set(sig, gid);
    return gid;
  };
}
export async function scaffold(v) {
  const silver = v.silver === undefined ? null : readSilver(v),
    all = silver ? silverRecords(silver) : rows(v).map(parseRow),
    byId = new Map(all.map((r) => [r.id, r]));
  const sourceCards = shards(sourcePath(v)),
    defs = sourceCards.flatMap((s) => s.revisions.map((r) => r.definition));
  const catalog = lookupSlots(),
    assign = assignGameplay(sourceCards, byId);
  const result = [],
    writes = [];
  for (const id of ids(v)) {
    const r = byId.get(id);
    if (!r) throw Error("Missing print " + id);
    const gid = assign(r);
    const data = candidate(r, gid, defs, catalog);
    const path = resolve(
      v.out ?? "artifacts/batch-drafts",
      gid + (data.TODO_MANUAL ? ".manual.json" : ".json"),
    );
    result.push({
      printId: id,
      gid,
      name: r.name,
      path,
      ...(r.review ? { review: r.review } : {}),
      data,
    });
    writes.push([path, await formatted(path, data)]);
  }
  if (v["with-test"]) writes.push([resolve(v["with-test"]), skeleton(v["with-test"], result)]);
  if (v.write) {
    if (silver)
      guardReports(
        v,
        writes.map(([path]) => path),
      );
    if (
      writes.some(([p]) => existsSync(p)) ||
      new Set(writes.map(([p]) => p.toLowerCase())).size !== writes.length
    )
      throw Error("Refusing to overwrite existing or duplicate files");
    for (const [p, b] of writes) write(p, b, "wx");
  }
  return {
    ...(silver ? { silver_sha256: silver.sha256 } : {}),
    mode: v.write ? "write" : "dry-run",
    manual: result.filter((x) => x.data.TODO_MANUAL).map((x) => x.printId),
    candidates: result,
  };
}
cli(import.meta.url, () =>
  scaffold(
    options(
      ["source", "db", "silver", "locale", "ids", "manifest", "out", "with-test"],
      ["dry-run", "write"],
    ),
  ),
);
