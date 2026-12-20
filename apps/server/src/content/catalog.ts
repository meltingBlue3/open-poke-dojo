import { projectCatalog, type ExecutionManifest } from "@open-poke-dojo/cards";
import { PublicCatalogSchema } from "@open-poke-dojo/protocol";
import type { SelectionPin } from "@open-poke-dojo/database";
import { digest } from "./material.js";

export const rehearsalScope = {
  region: "CN",
  language: "zh-CN",
  format: "standard",
  mode: "solo_mirror",
} as const;

export function publicCatalog(execution: ExecutionManifest, pin: SelectionPin) {
  if (
    pin.realm !== "rehearsal" ||
    pin.mode !== rehearsalScope.mode ||
    pin.format !== rehearsalScope.format
  )
    throw Error("CONTENT_INCOMPATIBLE");
  const cards = projectCatalog(execution);
  return PublicCatalogSchema.parse({
    ref: {
      protocolVersion: 2,
      mode: pin.mode,
      format: pin.format,
      catalogNamespace:
        "rehearsal/" + digest([pin.registryId, execution.catalogNamespace]).slice(0, 32),
      catalogRevision: pin.epoch,
      displayRevision: digest(["catalog.v1", cards]).slice(0, 32),
    },
    cards,
  });
}
