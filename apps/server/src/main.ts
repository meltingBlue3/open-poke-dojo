import { readFileSync } from "node:fs";
import { createDojoServer } from "./app.js";
import { packageProvider, verificationProvider } from "./content.js";
const { PORT, HOST, DATABASE_URL, PGLITE_DATA_DIR, OPD_CONTENT_PACKAGE, OPD_CONTENT_MODE } =
  process.env;
if (OPD_CONTENT_MODE && OPD_CONTENT_MODE !== "verification") throw Error("INVALID_CONTENT_MODE");
const verification = process.argv.includes("--verification") || OPD_CONTENT_MODE === "verification";
if (verification && OPD_CONTENT_PACKAGE) throw Error("AMBIGUOUS_CONTENT");
if (!verification && !OPD_CONTENT_PACKAGE)
  throw Error("Set OPD_CONTENT_PACKAGE or start with --verification");
const server = await createDojoServer({
  provider: OPD_CONTENT_PACKAGE
    ? packageProvider(readFileSync(OPD_CONTENT_PACKAGE))
    : await verificationProvider(),
  ...(DATABASE_URL ? { connectionString: DATABASE_URL } : {}),
  ...(PGLITE_DATA_DIR ? { dataDir: PGLITE_DATA_DIR } : {}),
});
await server.listen(Number(PORT ?? 3001), HOST);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void server.close());
