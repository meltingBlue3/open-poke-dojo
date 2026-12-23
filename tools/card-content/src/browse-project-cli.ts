import { createHash } from "node:crypto";
import { existsSync, linkSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { readConfirmedSource } from "@open-poke-dojo/card-import";
import { projectBrowseIndex } from "./browse-project.js";

const usage =
  "card-browse-project --store STORE --confirmed-batch ID --manifest-sha256 SHA --out NEW_INDEX.json";
function main(args: string[]) {
  if (args.length === 1 && args[0] === "--help") return console.log(usage);
  const { tokens, values } = parseArgs({
    args,
    tokens: true,
    options: {
      store: { type: "string" },
      "confirmed-batch": { type: "string" },
      "manifest-sha256": { type: "string" },
      out: { type: "string" },
    },
  });
  const { store, "confirmed-batch": batch, "manifest-sha256": digest, out } = values;
  if (
    tokens.length !== 4 ||
    Object.keys(values).length !== 4 ||
    !store ||
    !batch ||
    !digest ||
    !out
  )
    throw Error(usage);
  const destination = join(realpathSync(dirname(resolve(out))), basename(resolve(out)));
  const rel = relative(realpathSync(store), destination);
  if (!rel || (rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel)))
    throw Error("Destination must be outside the confirmed source store");
  if (existsSync(destination)) throw Error("Destination exists; use a new file");

  const source = readConfirmedSource(store, batch, digest);
  const index = projectBrowseIndex(source);
  const bytes = Buffer.from(JSON.stringify(index));
  if (bytes.length > 32 * 1024 * 1024)
    throw Error("Browse projection exceeds the server byte limit");
  // Link after writing: the destination is never partial, overwritten, or
  // followed as a symlink. Temp and destination share a filesystem.
  const staging = mkdtempSync(join(dirname(destination), ".opd-browse-"));
  try {
    const tmp = join(staging, "index.json");
    writeFileSync(tmp, bytes, { flag: "wx", mode: 0o600 });
    linkSync(tmp, destination);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  console.log(
    JSON.stringify({
      sourceSnapshotId: index.sourceSnapshotId,
      confirmedBatchId: batch,
      manifestSha256: digest,
      prints: index.prints.length,
      readyForAuthoring: source.manifest.verdicts.readyForAuthoringPrints,
      reviewOrRejectOnly: source.manifest.verdicts.reviewOrRejectOnlyPrints,
      playablePrintCount: null,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    }),
  );
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Browse projection failed");
  process.exitCode = 1;
}
