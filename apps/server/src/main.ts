import { createDojoServer } from "./app.js";
const { PORT, HOST, DATABASE_URL, PGLITE_DATA_DIR } = process.env;
const mode =
  process.env.OPD_CONTENT_MODE ??
  (process.argv.includes("--verification") ? "verification" : "formal");
if (mode !== "formal" && mode !== "verification") throw Error("INVALID_CONTENT_MODE");
const server = await createDojoServer({
  contentMode: mode,
  ...(DATABASE_URL ? { connectionString: DATABASE_URL } : {}),
  ...(PGLITE_DATA_DIR ? { dataDir: PGLITE_DATA_DIR } : {}),
});
await server.listen(Number(PORT ?? 3001), HOST);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void server.close());
