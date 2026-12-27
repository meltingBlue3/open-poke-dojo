import { readFileSync } from "node:fs";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { readPackage, sha256 } from "../../card-content/dist/index.js";
import { playPair } from "../../card-content/dist/play.js";

// Run after pnpm build and pnpm content:build. Each worker loads the same verified package.
function load(path) {
  return readPackage(readFileSync(path), sha256);
}
if (isMainThread) {
  const path = process.argv[2];
  const decks = load(path).presets.filter((p) => p.format === "standard");
  const pairs = decks.flatMap((a, i) => decks.slice(i + 1).map((b) => [a.id, b.id]));
  if (decks.length < 13) throw Error("expected at least 13 standard decks");
  const results = await Promise.all(
    Array.from(
      { length: 8 },
      (_, index) =>
        new Promise((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), {
            workerData: { path, pairs: pairs.filter((_, i) => i % 8 === index) },
          });
          const games = [];
          worker.on("message", (pair) => {
            console.log(JSON.stringify(pair));
            games.push(...pair.games);
          });
          worker.on("error", reject);
          worker.on("exit", (code) =>
            code ? reject(Error("worker exited " + code)) : resolve(games),
          );
        }),
    ),
  );
  const games = results.flat();
  const verified = games.filter((g) => g.replay === "verified").length;
  if (verified !== 2 * pairs.length) throw Error("incomplete pair sweep");
  console.log(
    JSON.stringify({
      decks: decks.length,
      games: games.length,
      verified,
      turns: games.reduce((s, g) => s + g.turns, 0),
      commits: games.reduce((s, g) => s + g.commits, 0),
      reasons: games.reduce((counts, g) => {
        counts[g.reason] = (counts[g.reason] ?? 0) + 1;
        return counts;
      }, {}),
    }),
  );
} else {
  const pkg = load(workerData.path);
  for (const [a, b] of workerData.pairs) {
    try {
      parentPort.postMessage(playPair(pkg, 715, a, b));
    } catch (error) {
      console.error(a, b, error);
      process.exitCode = 1;
    }
  }
}
