import { createDatabase, sql } from "@open-poke-dojo/database";
import { createRehearsalServer } from "./rehearsal-app.js";

const {
  OPD_REHEARSAL_RUNTIME_DATABASE_URL: connectionString,
  OPD_REHEARSAL_REGISTRY_ID: registryId,
  PORT,
} = process.env;
if (!connectionString || !registryId) throw Error("REHEARSAL_RUNTIME_REQUIRED");
const db = await createDatabase({ connectionString });
try {
  const { rows } = await db.db.execute(sql`
    select has_table_privilege(current_user,'content_evidence','SELECT')
      or has_table_privilege(current_user,'content_decisions','INSERT')
      or has_table_privilege(current_user,'content_channels','UPDATE')
      or has_table_privilege(current_user,'match_content_bindings','UPDATE') as privileged`);
  if (rows[0]?.privileged !== false) throw Error("RESTRICTED_ROLE_REQUIRED");
  const server = await createRehearsalServer(db, { realm: "rehearsal", registryId });
  try {
    const url = await server.listen(Number(PORT ?? 3001));
    console.info("Rehearsal listening on", url);
    process.send?.("ready");
  } catch (error) {
    await server.close();
    throw error;
  }
  let closing = false;
  async function shutdown() {
    if (closing) return;
    closing = true;
    try {
      await server.close();
    } finally {
      await db.close();
    }
  }
  for (const signal of ["SIGINT", "SIGTERM", "disconnect"])
    process.once(signal, () => void shutdown());
} catch {
  await db.close();
  throw Error("REHEARSAL_START_FAILED");
}
