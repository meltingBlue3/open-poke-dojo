import { parseArgs } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { buildPackage, readPackage, readContentJson, packageRules } from "@open-poke-dojo/cards";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { inspectSource } from "./source.js";
import { sha256 } from "./hash.js";

const [operation, ...args] = process.argv.slice(2);
function run() {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      input: string,
      out: string,
      store: string,
      "confirmed-batch": string,
      "manifest-sha256": string,
      prints: string,
    },
  });
  type Key = keyof typeof values;
  function required(k: Key) {
    const value = values[k];
    if (!value?.trim()) throw Error("Missing --" + k);
    return value;
  }
  function allow(...keys: Key[]) {
    if (
      tokens.length !== Object.keys(values).length ||
      Object.keys(values).some((k) => !keys.includes(k as Key))
    )
      throw Error("Duplicate or unexpected option");
  }
  const locators = ["store", "confirmed-batch", "manifest-sha256"] as const;
  function pin() {
    return {
      kind: "confirmed" as const,
      store: required("store"),
      confirmedBatchId: required("confirmed-batch"),
      expectedManifestSha256: required("manifest-sha256"),
    };
  }
  if (operation === "inspect-source") {
    allow(...locators, "prints");
    const ids = required("prints")
      .split(",")
      .map((n) => (/^[1-9]\d*$/u.test(n) ? Number(n) : NaN));
    return { schemaVersion: 1, operation, ...inspectSource(pin(), ids) };
  }

  if (operation !== "build" && operation !== "check")
    throw Error("Expected build, check or inspect-source");
  if (operation === "build") allow("input", "out");
  else allow("input");
  const bytes = readFileSync(required("input"));
  const encoded =
    operation === "build" ? buildPackage(readContentJson(bytes, "authoring"), sha256) : bytes;
  const pkg = readPackage(encoded, sha256);
  const audit = auditContentBundle(pkg.content, pkg.catalog, pkg.presets, {
    ...packageRules,
    format: pkg.format,
  });
  if (!audit.ok) throw Error(audit.errors.join("\n"));
  if (operation === "build") {
    const out = required("out");
    try {
      writeFileSync(out, encoded, { flag: "wx" });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      if (!readFileSync(out).equals(encoded))
        throw Error("Output already exists with different bytes. Use a new version and path.");
    }
  }
  return {
    version: pkg.content.version,
    sha256: pkg.sha256,
    ...(audit.blockedPairs.length ? { blockedPairs: audit.blockedPairs } : {}),
  };
}
try {
  console.log(JSON.stringify(run()));
} catch (error) {
  console.error(error instanceof Error ? error.message : "Invalid input");
  process.exitCode = 1;
}
