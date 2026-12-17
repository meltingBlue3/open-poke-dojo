import fs from "node:fs";
import path from "node:path";
import { digest, digestRows } from "./proof.js";
import type { FrozenRawRecord, NormalizedPrintArchive } from "./types.js";

interface Segment {
  readonly input: string;
  readonly checksum: string;
  readonly archives: readonly NormalizedPrintArchive[];
}

// Resume only fully written, verified segments for this exact scope, input and dictionary.
// Interrupted writes have a unique scratch suffix and are never considered checkpoints.
export function processSegment(
  directory: string | undefined,
  plan: string,
  records: readonly FrozenRawRecord[],
  produce: (record: FrozenRawRecord) => NormalizedPrintArchive,
): readonly NormalizedPrintArchive[] {
  if (!directory) return records.map(produce);
  const input = digest([plan, digestRows(records.map((r) => r.row))]);
  const segmentDir = path.join(directory, input);
  const filename = path.join(segmentDir, "segment.json");
  function read(): Segment {
    const saved = JSON.parse(fs.readFileSync(filename, "utf8")) as Segment;
    if (
      saved.input !== input ||
      saved.archives.length !== records.length ||
      saved.archives.some((a, i) => a.printId !== records[i]!.printId) ||
      digestRows(saved.archives) !== saved.checksum
    )
      throw new Error("Invalid segment evidence: " + input);
    return saved;
  }
  if (fs.existsSync(filename)) return read().archives;
  const archives = records.map(produce);
  const segment: Segment = { input, archives, checksum: digestRows(archives) };
  fs.mkdirSync(directory, { recursive: true });
  // Move a verified, non-empty directory. This works on volumes without hard links,
  // and an equally named segment that won the race must agree byte for byte.
  const temp = fs.mkdtempSync(path.join(directory, ".partial-"));
  try {
    fs.writeFileSync(path.join(temp, "segment.json"), JSON.stringify(segment), {
      flag: "wx",
      flush: true,
    });
    try {
      fs.renameSync(temp, segmentDir);
    } catch (e) {
      if (!fs.existsSync(filename)) throw e;
    }
    if (read().checksum !== segment.checksum) throw new Error("Conflicting segment: " + input);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  return archives;
}
