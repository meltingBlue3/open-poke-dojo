import { open } from "node:fs/promises";
import { createReadStream, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";

const [content, directory] = process.argv.slice(2);
if (!content || !directory) throw Error("Usage: node check-art.mjs CONTENT_JSON ART_DIRECTORY");
const manifest = JSON.parse(readFileSync(content, "utf8"));
async function indexedPrintIds() {
  if (
    manifest.schemaVersion !== 1 ||
    !/^[a-f0-9]{64}$/u.test(manifest.artifactSha256) ||
    manifest.artifactFile !== manifest.artifactSha256 + ".sqlite"
  )
    throw Error("Invalid rules manifest");
  const path = join(dirname(content), manifest.artifactFile);
  const digest = createHash("sha256");
  for await (const bytes of createReadStream(path)) digest.update(bytes);
  if (digest.digest("hex") !== manifest.artifactSha256) throw Error("Rules digest mismatch");
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return new Set(
      db
        .prepare("SELECT print_id FROM prints")
        .all()
        .map((p) => p.print_id),
    );
  } finally {
    db.close();
  }
}
const ids =
  manifest.artifactFile !== undefined
    ? await indexedPrintIds()
    : new Set(manifest.prints.map((p) => p.printId));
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
