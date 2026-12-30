import { open } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [content, directory] = process.argv.slice(2);
if (!content || !directory) throw Error("Usage: node check-art.mjs CONTENT_JSON ART_DIRECTORY");
const { prints } = JSON.parse(readFileSync(content, "utf8"));
const ids = new Set(prints.map((p) => p.printId));
let missing = 0;
for (const id of ids) {
  if (
    typeof id !== "string" ||
    id.includes("..") ||
    !/^(?:cn:[1-9]\d*|(?:en|ja):[A-Za-z0-9][A-Za-z0-9._-]{0,63})$(?![\s\S])/u.test(id)
  )
    throw Error("Unexpected print ID");
  for (const variant of ["thumbs", "webp"]) {
    const file = join(variant, id.slice(0, 2), id.slice(3) + ".webp");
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
