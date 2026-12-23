import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Authoring } from "../src/membership-schema.js";
import { runContentCli } from "./process.js";
// The fixture author deliberately includes its own practice presets. Build never does this.
export async function writeApprovedFixture(dir: string, x: Authoring, file = "source.json") {
  for (const f of x.formats)
    if (f.membership.kind === "reviewed-practice")
      f.membership.rosters = x.presets.filter((p) => p.format === f.id).map((p) => p.id);
  writeFileSync(join(dir, file), JSON.stringify(x));
  const r = await runContentCli(dir, "refresh-lock", "--input", file);
  if (r.status) throw Error(r.stderr);
}
