import { fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { sql } from "../packages/database/src/index.js";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { releaseFixture } from "../tools/card-content/test/release-material.js";
import { grantMatchAccess, publishFixture, target } from "./bound-fixture.js";

// Private parent process of the Playwright worker. Only the restricted
// app connection and registry name cross into the real HTTP service.
const pg = await temporaryPostgres();
let child: ChildProcess | undefined;
let fixture: ReturnType<typeof releaseFixture> | undefined;
async function stop() {
  if (child?.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
  child = undefined;
}
async function boot() {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^PG|^OPD_|DATABASE_URL/iu.test(key)),
  );
  const app = fork("apps/server/dist/rehearsal-main.js", [], {
    execArgv: [],
    env: {
      ...env,
      PORT: "3097",
      OPD_REHEARSAL_RUNTIME_DATABASE_URL: pg.url("web", "opd_reader"),
      OPD_REHEARSAL_REGISTRY_ID: target.registryId,
    },
  });
  child = app;
  await new Promise<void>((resolve, reject) => {
    app.once("message", () => resolve());
    app.once("exit", () => reject(Error("Rehearsal server exited")));
    app.once("error", reject);
  });
}
try {
  fixture = releaseFixture();
  const owner = await pg.connect("lab");
  const published = await publishFixture(owner, fixture);
  await pg.createRole(owner, "opd_reader");
  await grantMatchAccess(owner);
  await owner.db.execute(sql`grant select(registry_id,realm) on content_registry to opd_reader`);
  await owner.db.execute(sql`grant select,insert on users,sessions,trainer_profiles to opd_reader`);
  await owner.db.execute(
    sql`grant insert,delete,update(name,format,cards,catalog_ref,updated_at) on decks to opd_reader`,
  );
  await owner.db.execute(sql`grant usage on sequence deck_revision_seq to opd_reader`);
  await boot();
  process.send?.("ready");
  while (process.connected) {
    const [action] = await new Promise<[unknown]>((resolve) => {
      const disconnected = () => {
        process.off("message", read);
        resolve(["close"]);
      };
      const read = (value: unknown) => {
        process.off("disconnect", disconnected);
        resolve([value]);
      };
      process.once("message", read);
      process.once("disconnect", disconnected);
    });
    if (action === "close") break;
    if (action === "switch") {
      await published.change("activate", await published.second(), 1, published.A);
    } else if (action === "restart") {
      await stop();
      await boot();
    } else throw Error("Unknown test operation");
    process.send?.("ready");
  }
} finally {
  await stop();
  fixture?.close();
  await pg.close();
  if (process.connected) process.disconnect();
}
