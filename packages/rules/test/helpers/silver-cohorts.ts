import { readFileSync } from "node:fs";
import { packageBodySchema } from "../../../cards/src/index.js";

// These old cohort boundaries are part of the frozen Bronze evidence. Resolve live
// definitions from the surviving shard, but count each print only in its original cohort.
export const migrations = [
  { current: "GC-000193", ids: ["cn:11206"] },
  { current: "GC-000195", ids: ["cn:13055"] },
  { current: "GC-000456", ids: ["cn:17366"] },
  { current: "GC-000379", ids: ["cn:13917", "cn:13920"] },
  { current: "GC-001302", ids: ["cn:13912"] },
];
const schema = packageBodySchema.pick({ prints: true, revisions: true });
export function evidenceOwner(p: { gameplayId: string; printId: string }) {
  const subgroup = migrations.find((m) => m.current === p.gameplayId && m.ids.includes(p.printId));
  return subgroup ? p.gameplayId + "#" + subgroup.ids[0]!.slice(3) : p.gameplayId;
}
export function cohortShard(cohort: string) {
  const gid = cohort.split("#")[0]!;
  const file = new URL("../../../../content/source/cards/" + gid + ".json", import.meta.url);
  const shard = schema.parse(JSON.parse(readFileSync(file, "utf8")));
  const prints = shard.prints.filter((p) => evidenceOwner(p) === cohort);
  if (!prints.length) throw Error("Missing historical prints: " + cohort);
  return { gid, prints, revisions: shard.revisions };
}
