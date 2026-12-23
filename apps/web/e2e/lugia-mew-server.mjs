import { readFileSync } from "node:fs";
import { syntheticBrowseBytes } from "../../../scripts/release/synthetic-browse.mjs";
import { createDojoServer } from "../../server/dist/app.js";
import { packageProvider } from "../../server/dist/content.js";

// Real imported rosters against the ordinary package server and fresh in-memory DB.
// The fixed shuffle gives Lugia two Archeops + Ultra Ball and Mew both VMAX and
// Battle VIP Pass; no forced hands or injected battle state are needed.
const server = await createDojoServer({
  provider: packageProvider(
    readFileSync(new URL("../../../content/packages/cn-multi-7.3-d.json", import.meta.url)),
  ),
  browseIndex: syntheticBrowseBytes(),
  nextMatchSeed: () => 232262,
});
await server.listen(3103, "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void server.close());
