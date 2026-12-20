import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve, relative, isAbsolute, sep } from "node:path";
import {
  candidatePaths,
  contentLimits,
  parseCandidate,
  type CandidateFiles,
} from "@open-poke-dojo/cards";
import { sha256 } from "./hash.js";

export function readDocument(file: string) {
  const info = lstatSync(file);
  if (!info.isFile()) throw Error("Expected regular file: " + file);
  if (info.size > contentLimits.bytes) throw Error("RESOURCE_LIMIT");
  return readFileSync(file);
}

export function readCandidate(dir: string) {
  for (const sub of ["", "ledger", "execution"]) {
    const location = join(dir, sub);
    if (!lstatSync(location).isDirectory()) throw Error("Invalid package directory");
    const expected = sub
      ? candidatePaths.filter((p) => p.startsWith(sub + "/")).map((p) => p.slice(sub.length + 1))
      : ["candidate.json", "execution", "ledger"];
    if (JSON.stringify(readdirSync(location).sort()) !== JSON.stringify(expected))
      throw Error("Unexpected or missing candidate file in " + location);
  }
  const files = {} as CandidateFiles;
  for (const path of candidatePaths) files[path] = readDocument(join(dir, path));
  return files;
}
export function checkDirectory(dir: string) {
  return parseCandidate(readCandidate(dir), sha256);
}
export function writeCandidate(out: string, files: CandidateFiles) {
  return publishDirectory(out, (dir) => {
    for (const file of candidatePaths) writeDocument(dir, file, files[file]);
    return checkDirectory(dir);
  });
}
export function writeDocument(dir: string, file: string, bytes: Uint8Array) {
  const p = join(dir, file);
  mkdirSync(dirname(p), { recursive: true, mode: 0o700 });
  writeFileSync(p, bytes, { flag: "wx", flush: true, mode: 0o600 });
}
function physicalPath(target: string) {
  let root = target;
  while (!existsSync(root)) {
    const next = dirname(root);
    if (next === root) throw Error("Invalid path");
    root = next;
  }
  return resolve(realpathSync(root), relative(root, target));
}

function contains(parent: string, child: string) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
}

/** A successful append must not invalidate a directory it just verified.
 * Resolve existing ancestors as well, including directory junctions.
 * Reserved directories may be offline during an impact assessment. */
export function separateOutput(
  out: string,
  inputs: (string | undefined)[],
  reserved: (string | undefined)[] = [],
) {
  const target = resolve(out);
  if (existsSync(target)) throw Error("Output already exists");
  const dest = physicalPath(target);
  for (const input of inputs) {
    if (input && contains(realpathSync(input), dest))
      throw Error("Output must be outside input directories");
  }
  for (const path of reserved) {
    if (!path) continue;
    const root = physicalPath(resolve(path));
    if (contains(root, dest) || contains(dest, root))
      throw Error("Output overlaps a reserved directory");
  }
  return target;
}
export function publishDirectory<T>(out: string, writeAndVerify: (dir: string) => T) {
  const target = resolve(out);
  if (existsSync(target)) throw Error("Output already exists");
  const parent = dirname(target);
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, ".offline-"));
  try {
    const read = writeAndVerify(dir);
    if (existsSync(target)) throw Error("Output already exists");
    renameSync(dir, target);
    return read;
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
