import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDatabase, sql, type DojoDatabase } from "../src/index.js";

async function freePort() {
  const socket = createServer();
  await new Promise<void>((ok, fail) => {
    socket.once("error", fail);
    socket.listen(0, "127.0.0.1", ok);
  });
  const address = socket.address();
  await new Promise<void>((ok, fail) => socket.close((e) => (e ? fail(e) : ok())));
  if (!address || typeof address === "string") throw Error("No local port available");
  return address.port;
}

// Each run owns a fresh cluster. No inherited DSN, existing database, pgpass
// file or service is used. pg_ctl -w confirms start/stop before proceeding.
export async function temporaryPostgres() {
  const port = await freePort();
  const dir = mkdtempSync(join(tmpdir(), "opd-pg-"));
  const pass = join(dir, "password"),
    data = join(dir, "data"),
    log = join(dir, "server.log");
  const password = randomBytes(24).toString("hex");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^PG|DATABASE_URL/iu.test(k)),
  );
  const invoke = (name: string, args: string[]) =>
    execFileSync(name, args, { windowsHide: true, encoding: "utf8", env, stdio: "ignore" });
  const connections: DojoDatabase[] = [];
  let running = false;
  async function close() {
    try {
      await Promise.all(connections.map((db) => db.close()));
    } finally {
      if (running && existsSync(join(data, "postmaster.pid")))
        invoke("pg_ctl", ["stop", "-D", data, "-m", "fast", "-w"]);
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  }
  try {
    writeFileSync(pass, password + "\n", { flag: "wx", mode: 0o600 });
    invoke("initdb", [
      "-D",
      data,
      "--locale=C",
      "-E",
      "UTF8",
      "-U",
      "opd_owner",
      "--auth=scram-sha-256",
      "--pwfile=" + pass,
    ]);
    unlinkSync(pass);
    appendFileSync(
      join(data, "postgresql.conf"),
      "\nlisten_addresses='127.0.0.1'\nport=" + port + "\nunix_socket_directories=''\n",
    );
    invoke("pg_ctl", ["start", "-D", data, "-w", "-l", log]);
    running = true;
    const secrets = new Map([["opd_owner", password]]);
    function url(name: string, user = "opd_owner") {
      if (!secrets.has(user)) throw Error("Unprovisioned local role");
      return (
        "postgresql://" +
        user +
        ":" +
        secrets.get(user) +
        "@127.0.0.1:" +
        port +
        "/postgres?application_name=" +
        name
      );
    }
    return {
      url,
      close,
      async createRole(db: DojoDatabase, user: "opd_reader" | "opd_publisher" | "opd_auditor") {
        const secret = randomBytes(24).toString("hex");
        await db.db.execute(
          sql`create role ${sql.identifier(user)} login password '${sql.raw(secret)}'`,
        );
        secrets.set(user, secret);
      },
      async connect(name: string, user?: string) {
        const db = await createDatabase({ connectionString: url(name, user) });
        connections.push(db);
        return db;
      },
    };
  } catch (e) {
    const detail = existsSync(log) ? readFileSync(log, "utf8") : "";
    running ||= existsSync(join(data, "postmaster.pid"));
    await close();
    if (detail) throw Error(detail, { cause: e });
    throw e;
  }
}
