import { dirname, join } from "node:path";
import { cli, options, sourcePath, rows, shards, dump, guardReports } from "./card-batch-io.mjs";
import { parseRow, signature, eligible } from "./card-batch-facts.mjs";
import { classify, buckets } from "./card-batch-templates.mjs";

// External database identifiers identify prints/families, not the gameplay payload.
const playKey = (r) => signature({ ...r, gid: null });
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
export function cluster(v) {
  const all = rows(v).map(parseRow);
  const known = new Set(shards(sourcePath(v)).flatMap((s) => s.prints.map((p) => p.printId)));
  const implemented = new Set(all.filter((r) => known.has(r.id) && r.valid).map(playKey));
  const sets = new Map();
  for (const r of all) {
    if (!eligible(r, v) || known.has(r.id)) continue;
    const key = playKey(r);
    if (implemented.has(key)) continue;
    if (!sets.has(key)) {
      const [bucket, labels] = classify(r);
      sets.set(key, {
        bucket,
        labels,
        signature: key,
        printId: r.id,
        gameplayId: r.gid,
        name: r.name,
        printIds: [],
        gameplayIds: new Set(),
        products: new Set(),
      });
    }
    const g = sets.get(key);
    g.printIds.push(r.id);
    g.gameplayIds.add(r.gid);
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
        b.heat - a.heat || b.deckProductCoverage - a.deckProductCoverage || a.printId - b.printId,
    );
  const counts = Object.fromEntries(buckets.map((b) => [b, groups[b].length])),
    out = v.out ?? "artifacts/batch-plan/std-ghi-clusters.json";
  if (v.bucket && !buckets.includes(v.bucket)) throw Error("Unknown --bucket");
  const limit = Number(v.limit ?? sets.size);
  if (!Number.isSafeInteger(limit) || limit < 0) throw Error("Invalid --limit");
  const selected = (v.bucket ? groups[v.bucket] : Object.values(groups).flat()).slice(0, limit);
  if (v["split-workers"] && v["split-workers"] !== "2") throw Error("Expected --split-workers 2");
  guardReports(v, [
    out,
    ...(v["split-workers"]
      ? ["worker-a.json", "worker-b.json"].map((n) => join(dirname(out), n))
      : []),
  ]);
  dump(out, {
    counts,
    total: sets.size,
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
  return { out, counts, total: sets.size, selected: selected.length, workerSizes };
}
cli(import.meta.url, () =>
  cluster(options(["db", "source", "regs", "out", "split-workers", "bucket", "limit"], [])),
);
