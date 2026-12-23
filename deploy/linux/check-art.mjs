import { open } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [content, directory] = process.argv.slice(2);
if (!content || !directory) throw Error("Usage: node check-art.mjs CONTENT_JSON ART_DIRECTORY");
const { cards } = JSON.parse(readFileSync(content, "utf8"));
const ids = new Set(cards.flatMap((card) => card.prints.map((p) => p.printId)));
let missing = 0;
for (const id of ids) {
  if (!Number.isSafeInteger(id) || id < 1) throw Error("Unexpected print ID");
  for (const variant of ["thumbs", "webp"]) {
    const file = join(variant, id + ".webp");
    let handle;
    try {
      handle = await open(join(directory, file), "r");
      const header = Buffer.alloc(12);
      const { bytesRead } = await handle.read(header, 0, 12, 0);
      if (
        bytesRead !== 12 ||
        header.toString("ascii", 0, 4) !== "RIFF" ||
        header.toString("ascii", 8, 12) !== "WEBP"
      )
        throw Error();
    } catch {
      if (++missing <= 10) console.error("Missing/unreadable WebP:", file);
    } finally {
      await handle?.close();
    }
  }
}
console.log(
  `${ids.size} print IDs, ${ids.size * 2} expected assets, ${missing} missing or invalid`,
);
if (missing) process.exitCode = 1;
