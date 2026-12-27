import { scriptId, type ScriptRef } from "@open-poke-dojo/engine";

/** Project only the registered ID. Parameters belong to the private opening. */
export function summaryBehavior(a: { script?: ScriptRef }) {
  const behavior = scriptId(a.script);
  return behavior === undefined ? {} : { behavior };
}
