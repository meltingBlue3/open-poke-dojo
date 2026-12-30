import { comparePrintId, isCardPrintId } from "../packages/cards/dist/print-id.js";
import { readFileSync } from "node:fs";
import { readSilver, silverRecord, silverSlotText } from "./card-batch-silver.mjs";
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
  const refs = [...sh.prints].sort((a, b) => comparePrintId(b.printId, a.printId));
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
function bronzeTargets(source, byId) {
  const known = new Set(),
    knownSetNumbers = new Set(),
    targets = new Map();
  for (const sh of shards(source)) {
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
  return { known, knownSetNumbers, targets };
}
function bronzePlan(v) {
  const all = rows(v).map(parseRow),
    byId = new Map(all.map((r) => [r.id, r]));
  const { known, knownSetNumbers, targets } = bronzeTargets(sourcePath(v), byId);
  const planned = new Map(),
    skipped_mismatch = [],
    accepted = [];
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
  return {
    planned,
    report: {
      projection7_sha256: projection(accepted),
      skipped_count: skipped_mismatch.length,
      sample: accepted.slice(0, 16).map((r) => "cn:" + r.id),
      skipped_mismatch,
    },
  };
}
// A reviewed hold is per print, independent of its GC and of Silver's mirror partition.
function excludedPrints(value) {
  if (value === undefined) return new Set();
  const entries = value.split(",").map((id) => id.trim());
  if (entries.some((id) => !isCardPrintId(id)))
    throw Error("Invalid --exclude-prints: expected comma-separated print IDs");
  return new Set(entries);
}
function silverSelection(v) {
  const include = v.gids && new Set(csv(v.gids));
  const exclude = new Set(csv(v["exclude-gids"] ?? ""));
  return (gameplayId) => {
    const matches = (ids) => ids.has(gameplayId) || ids.has(gameplayId?.split(".")[0]);
    return !matches(exclude) && (!include || matches(include));
  };
}
function silverEvidence(owner, r) {
  const unchecked = r.attacks.filter((a) => a.abilityCost == null).map((a) => a.abilityName);
  return {
    ...owner,
    name: r.name,
    printId: r.id,
    mark: r.mark,
    setCode: r.set,
    collectorNumber: r.number,
    source_row_sha256: r.sourceRowSha256,
    ...(unchecked.length ? { unchecked_costs: unchecked } : {}),
  };
}
function silverPlan(v) {
  const held = excludedPrints(v["exclude-prints"]);
  const silver = readSilver({ ...v, regs: v.regs ?? "G,H,I" });
  const selected = silverSelection(v);
  const cards = shards(sourcePath(v));
  const authored = new Set(cards.map((s) => s.revisions[0]?.definition.gameplayId));
  const known = new Set(cards.flatMap((sh) => sh.prints.map((p) => p.printId)));
  const planned = new Map(),
    items = [],
    skipped = [],
    aliases = [];
  for (const sh of cards) {
    const def = sh.revisions[0]?.definition;
    const gameplayId = def?.gameplayId ?? sh.prints[0]?.gameplayId;
    if (!selected(gameplayId)) continue;
    const card = silver.resolve(gameplayId);
    if (!card) {
      skipped.push({ gameplayId, reason: "unmapped_identity" });
      continue;
    }
    const owner = { gameplayId, canonical_id: card.canonicalId };
    if (card.provisional) {
      skipped.push({ ...owner, reason: "provisional_identity" });
      continue;
    }
    const primary = authored.has(card.canonicalId) ? card.canonicalId : card.legacyId;
    if (card.canonicalId !== gameplayId && primary !== gameplayId) {
      aliases.push({ ...owner, primary });
      continue;
    }
    for (const p of card.prints) {
      if (known.has(p.id)) continue;
      if (held.has(p.id)) {
        skipped.push({ ...owner, printId: p.id, reason: "excluded_print" });
        continue;
      }
      const r = silverRecord(card, p);
      const reason = sh.revisions.length !== 1 ? "ambiguous_revision" : sameDefinition(r, def);
      if (reason) {
        skipped.push({ ...owner, printId: p.id, reason });
        continue;
      }
      const print = printFor(r, gameplayId, silverSlotText(r, def));
      if (!planned.has(sh)) planned.set(sh, []);
      planned.get(sh).push(print);
      known.add(p.id);
      items.push(silverEvidence(owner, r));
    }
  }
  return {
    planned,
    report: {
      silver_sha256: silver.sha256,
      items,
      alias_shards_detected: aliases,
      skipped_count: skipped.length,
      skipped,
    },
  };
}
export async function reprints(v) {
  if (v["exclude-prints"] !== undefined && v.silver === undefined)
    throw Error("--exclude-prints requires --silver");
  const { planned, report: details } = v.silver !== undefined ? silverPlan(v) : bronzePlan(v);
  if (v["out-report"]) guardReports(v, [v["out-report"]]);
  // Refuse an apply that would reformat existing bytes. All preflight before writing.
  const writes = [];
  if (v.apply)
    for (const [sh, append] of planned) writes.push([sh.file, await appendBytes(sh.file, append)]);
  for (const [file, bytes] of writes) write(file, bytes);
  const report = {
    mode: v.apply ? "apply" : "dry-run",
    new_prints: [...planned.values()].reduce((n, prints) => n + prints.length, 0),
    affected_cards: planned.size,
    ...details,
  };
  if (v["out-report"]) dump(v["out-report"], report);
  return report;
}
cli(import.meta.url, () =>
  reprints(
    options(
      [
        "db",
        "silver",
        "locale",
        "source",
        "regs",
        "gids",
        "exclude-gids",
        "exclude-prints",
        "out-report",
      ],
      ["dry-run", "apply"],
    ),
  ),
);
