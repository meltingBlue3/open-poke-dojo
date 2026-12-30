import { readFileSync } from "node:fs";
import { packageBodySchema } from "../../../cards/src/index.js";

// These old cohort boundaries are part of the frozen Bronze evidence. Resolve live
// definitions from the surviving shard, but count each print only in its original cohort.
export const migrations = [
  { legacy: "P0906.11206", current: "P0906", ids: [11206] },
  { legacy: "P0906.13055", current: "P0906.11208", ids: [13055] },
  { legacy: "P1008.17366", current: "P1008.16319", ids: [17366] },
  { legacy: "P0966.13917", current: "P0966", ids: [13917, 13920] },
  { legacy: "P854.13912", current: "P854.12724", ids: [13912] },
];
const schema = packageBodySchema.pick({ prints: true, revisions: true });
export function evidenceOwner(p: { gameplayId: string; printId: number }) {
  return migrations.find((m) => m.ids.includes(p.printId))?.legacy ?? p.gameplayId;
}
export function cohortShard(legacy: string) {
  const gid = migrations.find((m) => m.legacy === legacy)?.current ?? legacy;
  const file = new URL("../../../../content/source/cards/" + gid + ".json", import.meta.url);
  const shard = schema.parse(JSON.parse(readFileSync(file, "utf8")));
  const prints = shard.prints.filter((p) => evidenceOwner(p) === legacy);
  if (!prints.length) throw Error("Missing historical prints: " + legacy);
  return { gid, prints, revisions: shard.revisions };
}
