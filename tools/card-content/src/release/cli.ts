import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { createDatabase, releaseRepository } from "@open-poke-dojo/database";
import { readDocument } from "../files.js";
import { sha256 } from "../hash.js";
import { canonicalBytes } from "@open-poke-dojo/cards";
import { authenticateRequest, readSignedRequest, signRelease } from "./request.js";
import { stageRelease } from "./index.js";

function setting(name: string) {
  const value = process.env[name];
  if (!value?.trim()) throw Error("RELEASE_CONFIGURATION");
  return value;
}

async function dispatch(operation: string, args: string[]) {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: { request: string, realm: string, out: string },
  });
  if (tokens.length !== 2 || !values.request) throw Error("INVALID_RELEASE_REQUEST");
  const bytes = readDocument(values.request);
  if (operation === "sign-release") {
    if (!values.out) throw Error("INVALID_RELEASE_REQUEST");
    const signed = signRelease(
      bytes,
      readDocument(setting("OPD_RELEASE_KEY_FILE")).toString("utf8"),
    );
    const { request } = readSignedRequest(signed);
    try {
      writeFileSync(values.out, signed, { mode: 0o600, flag: "wx", flush: true });
      if (!readDocument(values.out).equals(signed)) throw Error("SIGNATURE_WRITE_FAILED");
    } catch {
      throw Error("SIGNATURE_WRITE_FAILED");
    }
    return {
      schemaVersion: 1,
      operation,
      realm: request.realm,
      operationId: request.operationId,
      requestDigest: sha256(canonicalBytes(request)),
    };
  }
  const { request } = readSignedRequest(bytes);
  if (operation !== "receipt" && request.command.action !== operation)
    throw Error("COMMAND_MISMATCH");
  const { realm } = request;
  if (realm !== values.realm) throw Error("RELEASE_FORBIDDEN");
  const prefix = realm === "production" ? "OPD_PRODUCTION_" : "OPD_REHEARSAL_";
  const connectionString = setting(prefix + "DATABASE_URL");
  if (!/^postgres(?:ql)?:\/\//u.test(connectionString)) throw Error("RELEASE_CONFIGURATION");
  const database = await createDatabase({ connectionString });
  try {
    if (operation === "receipt") {
      const verified = await authenticateRequest(database, realm, bytes);
      const result = await releaseRepository(database).receipt(verified);
      if (!result) throw Error("RECEIPT_NOT_FOUND");
      return result;
    }
    const needsArchive = operation !== "stop" && operation !== "revoke";
    return await stageRelease(
      {
        database,
        realm,
        archive: needsArchive ? setting(prefix + "ARCHIVE") : "",
        store: needsArchive ? setting(prefix + "SOURCE_STORE") : "",
        ...(operation === "register" ? { inbox: setting(prefix + "INBOX") } : {}),
      },
      bytes,
    );
  } finally {
    await database.close();
  }
}

// Never forward a database error, private path, key, report, or document in a
// CLI diagnostic. Unknown outcomes can be queried by the signed request.
export async function runRelease(operation: string, args: string[]) {
  try {
    return await dispatch(operation, args);
  } catch (e) {
    if (e instanceof Error && /^[A-Z][A-Z_]{1,63}$/u.test(e.message)) throw e;
    if (e instanceof Error && "code" in e && String(e.code).startsWith("ERR_PARSE_ARGS"))
      throw Error("INVALID_RELEASE_REQUEST");
    throw Error("RELEASE_UNCONFIRMED");
  }
}
