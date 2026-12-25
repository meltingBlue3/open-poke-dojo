import { fileURLToPath } from "node:url";
import { buildPackage } from "@open-poke-dojo/cards";
import { createDojoServer, packageProvider } from "@open-poke-dojo/server";
import { authoringInput } from "../../../tools/card-content/dist/authoring.js";
import { deriveMembership } from "../../../tools/card-content/dist/membership.js";
import { sha256 } from "../../../tools/card-content/dist/hash.js";

const source = fileURLToPath(new URL("../../../content/source", import.meta.url));
const provider = packageProvider(
  buildPackage(deriveMembership(authoringInput(source)).body, sha256),
);
const api = await createDojoServer({
  provider,
  nextMatchSeed: () => Number(process.argv[2]),
});

let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  api.io.disconnectSockets(true);
  api.app.server.closeAllConnections();
  await api.close();
  // The test owns this process; after closing socket, coordinator, HTTP and DB
  // resources, exit even if an imported module left a dormant timer alive.
  process.exit(0);
}
const stop = () =>
  void close().catch((error) => {
    console.error(error);
    process.exit(1);
  });
process.once("disconnect", stop);
process.on("message", (message) => {
  if (message === "close") stop();
});
const target = await api.listen(0);
if (process.connected) process.send(target);
else await close();
