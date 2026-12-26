import { verificationFaces } from "@open-poke-dojo/test-utils/verification";
import type { PublicCatalog, PublicFormatCatalog } from "@open-poke-dojo/protocol/client";
import { installCatalog } from "../src/services/catalog";

export const manifest: PublicCatalog = {
  catalogNamespace: "verification",
  contentVersion: "verification",
  formats: ["standard", "expanded"],
  formatMeta: {
    standard: { id: "standard", name: "标准赛制" },
    expanded: { id: "expanded", name: "开放赛制" },
  },
};
export const formatFixtures: PublicFormatCatalog[] = manifest.formats.map((format) => ({
  catalogNamespace: manifest.catalogNamespace,
  contentVersion: manifest.contentVersion,
  format,
  cards: Object.fromEntries(
    Object.entries(verificationFaces()).filter(([, face]) => face.formats.includes(format)),
  ),
}));
installCatalog(manifest, formatFixtures);
