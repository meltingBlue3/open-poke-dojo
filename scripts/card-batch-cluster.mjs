import { comparePrintId } from "../packages/cards/dist/print-id.js";
import { dirname, join } from "node:path";
import { cli, options, sourcePath, rows, shards, dump, guardReports } from "./card-batch-io.mjs";
import { parseRow, signature, eligible } from "./card-batch-facts.mjs";
import { readSilver, silverRecords } from "./card-batch-silver.mjs";
import { classify, buckets } from "./card-batch-templates.mjs";

// External database identifiers identify prints/families, not the gameplay payload.
const playKey = (r) => r.canonicalId ?? signature({ ...r, gid: null });
function partition(items) {
  const roots = new Map();
  function root(id) {
    let p = id;
    while (roots.has(p)) p = roots.get(p);
    return p;
  }
  for (const g of items)
    for (const id of g.gameplayIds) {
      const a = root(g.gameplayId),
        b = root(id);
      if (a !== b) roots.set(b, a);
    }
  const workers = [[], []],
    assigned = new Map();
  for (const g of items) {
    const id = root(g.gameplayId);
    if (!assigned.has(id)) assigned.set(id, workers[0].length <= workers[1].length ? 0 : 1);
    workers[assigned.get(id)].push(g);
  }
  return workers;
}
function unimplemented(v) {
  const silver = v.silver === undefined ? null : readSilver({ ...v, regs: v.regs ?? "G,H,I" });
  const all = silver ? silverRecords(silver) : rows(v).map(parseRow);
  const cards = shards(sourcePath(v));
  const known = new Set(cards.flatMap((s) => s.prints.map((p) => p.printId)));
  const implemented = new Set(all.filter((r) => known.has(r.id) && r.valid).map(playKey));
  if (silver) {
    for (const sh of cards) {
      const owner = silver.resolve(sh.revisions[0].definition.gameplayId);
      if (owner) implemented.add(owner.canonicalId);
    }
  }
  const pending = all.filter(
    (r) => (silver || eligible(r, v)) && !known.has(r.id) && !implemented.has(playKey(r)),
  );
  return { pending, silver };
}
function classifyGroups(pending) {
  const sets = new Map();
  for (const r of pending) {
    const key = playKey(r);
    if (!sets.has(key)) {
      const [bucket, labels] = classify(r);
      sets.set(key, {
        bucket,
        labels,
        signature: key,
        ...(r.canonicalId ? { provisional: r.provisional } : {}),
        printId: r.id,
        gameplayId: r.provisional ? r.gid : (r.canonicalId ?? r.gid),
        name: r.name,
        printIds: [],
        gameplayIds: new Set(),
        products: new Set(),
      });
    }
    const g = sets.get(key);
    g.printIds.push(r.id);
    g.gameplayIds.add(r.provisional ? r.gid : (r.canonicalId ?? r.gid));
    g.products.add(r.set);
  }
  const groups = Object.fromEntries(buckets.map((b) => [b, []]));
  for (const g of sets.values()) {
    const products = [...g.products].sort();
    groups[g.bucket].push({
      ...g,
      products,
      gameplayIds: [...g.gameplayIds].sort(),
      heat: g.printIds.length,
      deckProductCoverage: products.filter((x) => /^(?:CSVM|CSVE|CSD)/u.test(x)).length,
    });
  }
  for (const group of Object.values(groups))
    group.sort(
      (a, b) =>
        b.heat - a.heat ||
        b.deckProductCoverage - a.deckProductCoverage ||
        comparePrintId(a.printId, b.printId),
    );
  return { groups, total: sets.size };
}
export function cluster(v) {
  const { pending, silver } = unimplemented(v);
  const { groups, total } = classifyGroups(pending);
  const counts = Object.fromEntries(buckets.map((b) => [b, groups[b].length])),
    out = v.out ?? "artifacts/batch-plan/std-ghi-clusters.json";
  if (v.bucket && !buckets.includes(v.bucket)) throw Error("Unknown --bucket");
  const limit = Number(v.limit ?? total);
  if (!Number.isSafeInteger(limit) || limit < 0) throw Error("Invalid --limit");
  const selected = (v.bucket ? groups[v.bucket] : Object.values(groups).flat()).slice(0, limit);
  if (v["split-workers"] && v["split-workers"] !== "2") throw Error("Expected --split-workers 2");
  guardReports(v, [
    out,
    ...(v["split-workers"]
      ? ["worker-a.json", "worker-b.json"].map((n) => join(dirname(out), n))
      : []),
  ]);
  const metadata = silver ? { silver_sha256: silver.sha256 } : {};
  dump(out, {
    ...metadata,
    counts,
    total,
    groups,
    ...(v.limit || v.bucket ? { selection: selected.map((x) => x.printId) } : {}),
  });
  let workerSizes;
  if (v["split-workers"]) {
    // A shared raw gameplay ID is never assigned to competing shard authors.
    const workers = partition(selected);
    workers.forEach((items, i) =>
      dump(join(dirname(out), "worker-" + ["a", "b"][i] + ".json"), { items }),
    );
    workerSizes = workers.map((x) => x.length);
  }
  return { ...metadata, out, counts, total, selected: selected.length, workerSizes };
}
cli(import.meta.url, () =>
  cluster(
    options(
      ["db", "silver", "locale", "source", "regs", "out", "split-workers", "bucket", "limit"],
      [],
    ),
  ),
);
