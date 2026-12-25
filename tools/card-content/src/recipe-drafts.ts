import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalBytes, packageBodySchema, readContentJson } from "@open-poke-dojo/cards";
import type { ConfirmedSource } from "@open-poke-dojo/card-import";
import { z } from "zod";
import { sha256 } from "./hash.js";
import { defineEnergyCard, definePokemonCard } from "./card-templates.js";
import { expandAttackTemplate } from "./recipe-attack-templates.js";
import { maxRecipePrints, recipeReport } from "./recipes.js";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const shard = packageBodySchema.pick({ prints: true, revisions: true });
const registryShard = z.strictObject({
  prints: shard.shape.prints.element.array(),
  revisions: shard.shape.revisions.element.array(),
});
const ids = packageBodySchema.shape.prints.element.shape;
const mapping = z.strictObject({
  confirmedBatchId: z.string(),
  manifestSha256: z.string(),
  cards: z
    .strictObject({
      printId: ids.printId,
      gameplayId: ids.gameplayId,
      definitionId: ids.gameplayId,
      attacks: z.strictObject({ sourceSlot: z.string(), id: ids.gameplayId }).array(),
    })
    .array()
    .min(1)
    .max(maxRecipePrints),
});
type Shard = z.infer<typeof shard>;
// Read the registry in the checkout, not a runtime package. An existing print cannot be
// reassigned and a revision is immutable. Sibling ID proposals must be resolved by the author.
function registry() {
  const prints = new Map<number, string>(),
    revisions = new Map<string, string>(),
    gameplay = new Map<string, Set<string>>();
  const folder = join(root, "content/source/cards");
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    const row = registryShard.parse(
      readContentJson(readFileSync(join(folder, entry.name)), "authoring"),
    );
    for (const p of row.prints) {
      if (prints.has(p.printId)) throw Error("Duplicate registered print: " + p.printId);
      prints.set(p.printId, p.gameplayId);
    }
    for (const r of row.revisions) {
      const d = r.definition;
      if (revisions.has(d.definitionId))
        throw Error("Duplicate registered revision: " + d.definitionId);
      revisions.set(d.definitionId, sha256(canonicalBytes(r)));
      const signatures = gameplay.get(d.gameplayId) ?? new Set<string>();
      signatures.add(JSON.stringify([d.category, d.name]));
      gameplay.set(d.gameplayId, signatures);
    }
  }
  return { prints, revisions, gameplay };
}
function distinct<T>(values: readonly T[], kind: string) {
  if (new Set(values).size !== values.length) throw Error("Duplicate " + kind + " in mapping");
}
const attributeOtherThan = (code: number) => (code === 1 ? 2 : 1);
export function scaffold(def: Shard["revisions"][number]["definition"]) {
  if (def.category === "energy") {
    const attr = def.provides![0]!;
    return [
      { given: { attachedDraftCopies: 1 }, when: { cost: [attr] }, then: { payable: true } },
      { given: { attachedDraftCopies: 1 }, when: { cost: [attr, attr] }, then: { payable: false } },
      {
        given: { attachedDraftCopies: 1 },
        when: { cost: [attributeOtherThan(attr)] },
        then: { payable: false },
      },
    ];
  }
  if (def.category !== "pokemon") throw Error("Unsupported recipe family");
  return def.attacks.flatMap((a) => {
    // The generic cost code 11 can be satisfied by any one ordinary energy unit.
    const index = a.cost.findIndex((c) => c !== 11);
    // Do not let a spare color matching the missing typed unit rescue the negative case.
    const filler = index < 0 ? 1 : attributeOtherThan(a.cost[index]!);
    const paid = a.cost.map((c) => (c === 11 ? filler : c));
    const wrong = paid.map((c, i) => (i === index ? attributeOtherThan(c) : c));
    return [
      {
        given: { attachedBasicUnits: paid },
        when: { attack: a.id },
        then: { legal: true, damage: a.damage },
      },
      {
        given: { attachedBasicUnits: paid.slice(1) },
        when: { attack: a.id },
        then: { legal: false },
      },
      ...(index < 0
        ? []
        : [
            {
              given: { attachedBasicUnits: wrong },
              when: { attack: a.id },
              then: { legal: false },
            },
          ]),
    ];
  });
}

export function planDrafts(source: ConfirmedSource, selected: number[], bytes: Uint8Array) {
  const assignments = mapping.parse(readContentJson(bytes, "authoring"));
  const report = recipeReport(source, selected);
  if (
    assignments.confirmedBatchId !== report.pin.confirmedBatchId ||
    assignments.manifestSha256 !== report.pin.manifestSha256
  )
    throw Error("Mapping belongs to another confirmed batch or manifest");
  for (const key of ["printId", "gameplayId", "definitionId"] as const)
    distinct(
      assignments.cards.map((c) => c[key]),
      key,
    );
  const byPrint = new Map(assignments.cards.map((c) => [c.printId, c]));
  if (
    byPrint.size !== report.prints.length ||
    report.prints.some((p) => !byPrint.has(p.evidence.printId))
  )
    throw Error("Map exactly the selected prints");
  const registered = registry();
  const records = report.prints.map((p) => {
    const printId = p.evidence.printId;
    if (p.status !== "candidate" || !p.recipe)
      throw Error(
        "Print " + printId + " needs review: " + p.diagnostics?.map((d) => d.code).join(","),
      );
    const { gameplayId, definitionId, attacks } = byPrint.get(printId)!;
    const expected = p.recipe.family === "basic_energy" ? [] : p.recipe.parameters.attacks;
    distinct(
      attacks.map((a) => a.sourceSlot),
      "sourceSlot",
    );
    distinct(
      attacks.map((a) => a.id),
      "attack ID",
    );
    const bound = new Map(attacks.map((a) => [a.sourceSlot, a.id]));
    if (bound.size !== expected.length || expected.some((a) => !bound.has(a.sourceSlot)))
      throw Error("Map exactly the attack slots for print " + printId);
    const archive = source.readArchive(printId);
    const names = new Map(archive.rawSlots.map((slot) => [slot.slotKey, slot.rawName]));
    const identity = { gameplayId, definitionId, name: archive.rawName };
    const definition =
      p.recipe.family === "basic_energy"
        ? defineEnergyCard({ ...p.recipe.parameters, ...identity })
        : definePokemonCard({
            ...p.recipe.parameters,
            ...identity,
            attacks: expected.map(({ sourceSlot, cost, damage, template }) => ({
              id: bound.get(sourceSlot)!,
              name: names.get(sourceSlot)!,
              cost,
              damage,
              ...(template ? { a5Effect: [expandAttackTemplate(template)] } : {}),
            })),
          });
    const card = shard.parse({
      prints: [
        {
          printId,
          gameplayId,
          setCode: archive.commodityCode,
          ...(archive.collectionNumber ? { collectorNumber: archive.collectionNumber } : {}),
        },
      ],
      revisions: [{ definition }],
    });
    const revision = card.revisions[0]!;
    const known = registered.gameplay.get(gameplayId);
    if (
      known &&
      !known.has(JSON.stringify([revision.definition.category, revision.definition.name]))
    )
      throw Error("Registered gameplay identity conflict: " + gameplayId);
    if (registered.prints.has(printId) && registered.prints.get(printId) !== gameplayId)
      throw Error("Registered print identity conflict: " + printId);
    if (
      registered.revisions.has(definitionId) &&
      registered.revisions.get(definitionId) !== sha256(canonicalBytes(revision))
    )
      throw Error("Registered revision conflict: " + definitionId);
    const file = "print-" + printId + ".draft.json";
    return {
      file,
      card,
      review: {
        file,
        sha256: sha256(canonicalBytes(card)),
        gameplayId,
        definitionId,
        family: p.recipe.family,
        parameters: p.recipe.parameters,
        attackAssignments: expected.map(({ sourceSlot }) => ({
          sourceSlot,
          id: bound.get(sourceSlot)!,
        })),
        ...p.evidence,
        // This is evidence to test, not an engine execution or an admission verdict.
        scenario:
          "isolated active Pokemon, attack permitted this turn, no modifiers, weakness or resistance on target",
        testCases: scaffold(revision.definition),
      },
    };
  });
  return {
    records,
    review: {
      kind: "card_authoring_draft_review",
      schemaVersion: 1,
      reviewOnly: true,
      pin: report.pin,
      receiptSha256: source.receiptSha256,
      reviewedMatrixSha256: report.reviewedMatrixSha256,
      mappingSha256: sha256(bytes),
      prints: records.map((r) => r.review),
    },
  };
}
function within(path: string, dir: string) {
  const rel = relative(dir, path);
  return !rel || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel));
}
export function writeDrafts(output: string, store: string, plan: ReturnType<typeof planDrafts>) {
  const dest = resolve(output);
  const parent = realpathSync(dirname(dest));
  const path = join(parent, basename(dest));
  if (within(path, realpathSync(store)) || within(path, realpathSync(root)))
    throw Error("Draft output must be outside the source store and checkout");
  for (let dir = parent; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) throw Error("Draft output must be outside a Git checkout");
    if (dirname(dir) === dir) break;
  }
  // All selection, schema and identity checks finished before this point. Exclusive
  // directory creation includes dangling symlinks and prevents overwriting any old run.
  mkdirSync(path, { mode: 0o700 });
  const write = (file: string, value: unknown) =>
    writeFileSync(join(path, file), JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
  for (const r of plan.records) write(r.file, r.card);
  writeFileSync(
    join(path, "cases.test.mjs"),
    readFileSync(new URL("../templates/draft-cases.mjs", import.meta.url)),
    { flag: "wx", mode: 0o600 },
  );
  if (plan.records.some((r) => r.review.family === "simple_attack_effects"))
    writeFileSync(
      join(path, "effect-cases.mjs"),
      readFileSync(new URL("../templates/effect-cases.mjs", import.meta.url)),
      { flag: "wx", mode: 0o600 },
    );
  // Write the completion manifest last. A partial I/O failure has no review manifest.
  write("review.json", plan.review);
  return { directory: path, drafts: plan.records.length, review: "review.json", reviewOnly: true };
}
