import { readFileSync } from "node:fs";
import {
  cli,
  options,
  sourcePath,
  rows,
  shards,
  csv,
  projection,
  guardReports,
  formatText,
  write,
  dump,
} from "./card-batch-io.mjs";
import {
  parseRow,
  signature,
  sameDefinition,
  printFor,
  eligible,
  clean,
  trainerEvidence,
} from "./card-batch-facts.mjs";

// Find the original array without reserializing the rest of the shard. Strings may contain brackets.
function arraySpan(text) {
  const key = /^\s*"prints"\s*:\s*(\[)/mu.exec(text);
  if (!key) throw Error("Missing top-level prints array");
  const start = key.index + key[0].length - 1;
  let depth = 0,
    quoted = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return [start, i];
  }
  throw Error("Unclosed prints array");
}
async function appendBytes(file, append) {
  const before = readFileSync(file, "utf8"),
    [start, end] = arraySpan(before),
    old = JSON.parse(before);
  const prefix = before.slice(0, end).trimEnd();
  const injected =
    prefix +
    (old.prints.length ? "," : "") +
    "\n" +
    append.map((p) => JSON.stringify(p, null, 2)).join(",\n") +
    "\n" +
    before.slice(end);
  const bytes = await formatText(file, injected),
    [a, b] = arraySpan(bytes);
  if (
    bytes.slice(0, a) !== before.slice(0, start) ||
    bytes.slice(b) !== before.slice(end) ||
    JSON.stringify(JSON.parse(bytes)) !==
      JSON.stringify({ ...old, prints: [...old.prints, ...append] })
  )
    throw Error("Refusing non-print changes: " + file);
  return bytes;
}
function matchPrint(r, def, old, byId) {
  const ref = byId.get(old.printId);
  if (!ref?.valid || signature(r) !== signature(ref)) return "source_gameplay_signature";
  if (
    r.category === "trainer" &&
    (!r.trainer.body || (old.text && trainerEvidence(r.d, old.text).body !== r.trainer.body))
  )
    return "latest_trainer_text";
  if (
    r.category === "energy" &&
    ((!def.basic && !clean(r.d.ruleText)) || (old.text && clean(old.text) !== clean(r.d.ruleText)))
  )
    return "latest_energy_text";
  if (r.category === "pokemon" || r.features.length) {
    const evidence = slotTexts(r, def);
    if (Object.entries(old.slotText ?? {}).some(([k, v]) => clean(v) !== clean(evidence[k])))
      return "latest_slot_text";
  }
  return null;
}
function match(r, sh, byId) {
  const def = sh.revisions[0].definition;
  const err = sameDefinition(r, def);
  if (err) return err;
  if (sh.revisions.length !== 1) return "ambiguous_revision";
  // Check all already-reviewed prints in this single-revision shard (newest first) so a newer
  // print with an incomplete source field or minor wording refresh does not block exact reprints.
  const refs = [...sh.prints].sort((a, b) => b.printId - a.printId);
  let primaryError = null;
  for (const old of refs) {
    const reason = matchPrint(r, def, old, byId);
    if (!reason) return null;
    if (!primaryError) primaryError = reason;
  }
  return primaryError ?? "source_gameplay_signature";
}
function slotTexts(r, def) {
  return Object.fromEntries([
    ...r.attacks.flatMap((a, i) =>
      a.abilityText && a.abilityText !== "none" ? [[def.attacks[i].id, a.abilityText]] : [],
    ),
    ...r.features.map((f, i) => [(def.asPokemon ?? def).abilities[i].id, f.featureDesc]),
  ]);
}
export async function reprints(v) {
  const all = rows(v).map(parseRow),
    byId = new Map(all.map((r) => [r.id, r]));
  const known = new Set(),
    knownSetNumbers = new Set(),
    targets = new Map(),
    planned = new Map(),
    skipped_mismatch = [],
    accepted = [];
  for (const sh of shards(sourcePath(v))) {
    const rawGids = new Set();
    for (const p of sh.prints) {
      known.add(p.printId);
      if (p.setCode && p.collectorNumber) knownSetNumbers.add(`${p.setCode}\0${p.collectorNumber}`);
      const gid = byId.get(p.printId)?.gid;
      if (gid) rawGids.add(gid);
    }
    const own = sh.revisions[0].definition.gameplayId;
    rawGids.add(own.split(".")[0]);
    for (const gid of rawGids) {
      if (!targets.has(gid)) targets.set(gid, []);
      targets.get(gid).push(sh);
    }
  }
  const incl = v.gids && new Set(csv(v.gids)),
    excl = new Set(csv(v["exclude-gids"] ?? ""));
  for (const r of all) {
    if (
      !eligible(r, v) ||
      known.has(r.id) ||
      !targets.has(r.gid) ||
      excl.has(r.gid) ||
      (incl && !incl.has(r.gid))
    )
      continue;
    const result = targets.get(r.gid).map((sh) => ({ sh, error: match(r, sh, byId) })),
      ok = result.filter((x) => !x.error);
    if (ok.length !== 1) {
      skipped_mismatch.push({
        printId: r.id,
        yorenCode: r.gid,
        reason: ok.length ? "ambiguous_identity" : result.map((x) => x.error).join("/"),
      });
      continue;
    }
    const setKey = `${r.set}\0${r.number}`;
    if (knownSetNumbers.has(setKey)) {
      skipped_mismatch.push({
        printId: r.id,
        yorenCode: r.gid,
        reason: "duplicate_set_collector_variant",
      });
      continue;
    }
    knownSetNumbers.add(setKey);
    const sh = ok[0].sh,
      def = sh.revisions[0].definition;
    if (!planned.has(sh)) planned.set(sh, []);
    planned.get(sh).push(printFor(r, def.gameplayId, slotTexts(r, def)));
    accepted.push(r.raw);
  }
  if (v["out-report"]) guardReports(v, [v["out-report"]]);
  // Refuse an apply that would reformat existing bytes. All preflight before writing.
  const writes = [];
  if (v.apply)
    for (const [sh, append] of planned) writes.push([sh.file, await appendBytes(sh.file, append)]);
  for (const [file, bytes] of writes) write(file, bytes);
  const report = {
    mode: v.apply ? "apply" : "dry-run",
    new_prints: accepted.length,
    affected_cards: planned.size,
    projection7_sha256: projection(accepted),
    skipped_count: skipped_mismatch.length,
    sample: accepted.slice(0, 16).map((r) => r.id),
    skipped_mismatch,
  };
  if (v["out-report"]) dump(v["out-report"], report);
  return report;
}
cli(import.meta.url, () =>
  reprints(
    options(["db", "source", "regs", "gids", "exclude-gids", "out-report"], ["dry-run", "apply"]),
  ),
);
