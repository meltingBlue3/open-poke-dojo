import { createDojoServer } from "./app.js";
const { PORT, HOST, DATABASE_URL, PGLITE_DATA_DIR } = process.env;
const server = await createDojoServer({
  ...(DATABASE_URL ? { connectionString: DATABASE_URL } : {}),
  ...(PGLITE_DATA_DIR ? { dataDir: PGLITE_DATA_DIR } : {}),
});
await server.listen(Number(PORT ?? 3001), HOST);
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void server.close());
