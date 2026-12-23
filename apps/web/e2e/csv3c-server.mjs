import { readFileSync } from "node:fs";
import { createDojoServer } from "../../server/dist/app.js";
import { packageProvider } from "../../server/dist/content.js";

// Use the original rosters, the ordinary server and an isolated in-memory database.
// The fixed deal puts a Basic Pokémon among the face-down Prizes and gives
// Lost Zone Box access to both private top-deck choices on its first turn.
const server = await createDojoServer({
  provider: packageProvider(
    readFileSync(new URL("../../../content/packages/cn-multi-7.3-b.json", import.meta.url)),
  ),
  nextMatchSeed: () => 282632,
});
await server.listen(3102, "127.0.0.1");
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void server.close());
