import { readFileSync } from "node:fs";
import { readBrowseIndexBytes } from "./catalog/browse.js";
import { createDojoServer } from "./app.js";
import { packageProvider, verificationProvider } from "./content.js";
async function start() {
  const { PORT, HOST, DATABASE_URL, PGLITE_DATA_DIR, OPD_CONTENT_PACKAGE, OPD_CONTENT_MODE } =
    process.env;
  if (OPD_CONTENT_MODE && OPD_CONTENT_MODE !== "verification") throw Error("INVALID_CONTENT_MODE");
  const verification =
    process.argv.includes("--verification") || OPD_CONTENT_MODE === "verification";
  if (verification && OPD_CONTENT_PACKAGE) throw Error("AMBIGUOUS_CONTENT");
  if (!verification && !OPD_CONTENT_PACKAGE)
    throw Error("Set OPD_CONTENT_PACKAGE or start with --verification");
  const server = await createDojoServer({
    ...(process.env.OPD_BROWSE_INDEX !== undefined
      ? { browseIndex: readBrowseIndexBytes(process.env.OPD_BROWSE_INDEX) }
      : {}),
    provider: OPD_CONTENT_PACKAGE
      ? packageProvider(readFileSync(OPD_CONTENT_PACKAGE))
      : await verificationProvider(),
    ...(DATABASE_URL ? { connectionString: DATABASE_URL } : {}),
    ...(PGLITE_DATA_DIR ? { dataDir: PGLITE_DATA_DIR } : {}),
  });
  await server.listen(Number(PORT ?? 3001), HOST);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void server.close());
}

try {
  await start();
} catch (err) {
  if (process.env.NODE_ENV !== "production") throw err;
  // Driver and filesystem errors can contain connection strings or private paths.
  console.error(JSON.stringify({ level: 50, msg: "server_start_failed" }));
  process.exit(1);
}
