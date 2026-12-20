import { parseArgs } from "node:util";
import { join } from "node:path";
import { parseCandidate } from "@open-poke-dojo/cards";
import { verifyCandidate, recheckEvidence, assessVerifiedPair } from "@open-poke-dojo/rule-audit";
import { confirmedRecords } from "./source.js";
import { sha256 } from "./hash.js";
import { readEvidence, writeEvidence, readPair, writePair } from "./evidence.js";
import {
  checkDirectory,
  readCandidate,
  readDocument,
  writeCandidate,
  separateOutput,
} from "./files.js";
import { freezeCandidate, inspectSource } from "./index.js";

const [operation, ...args] = process.argv.slice(2);
function run() {
  const string = { type: "string" } as const;
  const { values, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      authoring: string,
      fixture: string,
      out: string,
      dir: string,
      store: string,
      "confirmed-batch": string,
      "manifest-sha256": string,
      prints: string,
      "candidate-digest": string,
      "evidence-digest": string,
      evidence: string,
      "run-id": string,
      operator: string,
      decks: string,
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
  const output = () =>
    separateOutput(required("out"), [
      values.dir,
      values.evidence,
      values.store ? join(values.store, "candidates") : undefined,
    ]);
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
  if (operation === "verify" || operation === "check-evidence" || operation === "assess-pair") {
    const files = readCandidate(required("dir"));
    const candidate = parseCandidate(files, sha256);
    const candidateDigest = required("candidate-digest");
    const { purpose } = candidate.header;
    if (candidate.header.candidateDigest !== candidateDigest)
      throw Error("Unexpected candidate digest");
    const common: Key[] = ["dir", "candidate-digest", ...(purpose === "formal" ? locators : [])];
    const bindings: Key[] = ["evidence", "evidence-digest"];
    if (operation === "verify") allow(...common, "run-id", "operator", "out");
    else if (operation === "check-evidence") allow(...common, ...bindings);
    else allow(...common, ...bindings, "decks", "out");
    const source =
      purpose === "formal"
        ? confirmedRecords(
            pin(),
            candidate.ledger.records.map((r) => r.source.printId),
          )
        : undefined;
    const base = { schemaVersion: 1, operation, authorization: "not_checked" };
    const locator = () => ({ candidateDigest, evidenceDigest: required("evidence-digest") });
    if (operation === "assess-pair") {
      const request = readPair(required("decks"));
      const out = output();
      const result = assessVerifiedPair(
        files,
        readEvidence(required("evidence"), files),
        locator(),
        request,
        source,
      );
      writePair(out, result.privateReport);
      if (!result.decision.eligible) process.exitCode = 2;
      return { ...base, ...result.decision };
    }
    function execute() {
      const out = output();
      const run = {
        candidateDigest,
        operator: required("operator"),
        runId: required("run-id"),
        recordedAt: new Date().toISOString(),
      };
      const result = verifyCandidate(files, run, source);
      writeEvidence(out, files, result);
      return result;
    }
    const { allPassed, evidenceDigest, report, coverage } =
      operation === "verify"
        ? execute()
        : recheckEvidence(files, readEvidence(required("evidence"), files), locator(), source);
    if (!allPassed) process.exitCode = 2;
    return {
      ...base,
      candidateDigest,
      purpose,
      evidenceDigest,
      runId: report.runId,
      allPassed,
      coverage,
      planned: report.results.length,
      passed: report.results.filter((r) => r.status === "passed").length,
      failed: report.results.filter((r) => r.status === "failed").length,
      blocked: report.results.filter((r) => r.status === "blocked").length,
      incomplete: report.results.filter((r) => r.status === "incomplete").length,
      notRun: report.results.filter((r) => r.status === "not_run").length,
    };
  }
  function candidate() {
    if (operation === "check") {
      allow("dir");
      return checkDirectory(required("dir"));
    }
    if (operation !== "freeze")
      throw Error("Expected inspect-source, freeze, check, verify, check-evidence or assess-pair");
    const fixture = values.fixture !== undefined;
    allow("authoring", "out", ...(fixture ? ["fixture" as const] : locators));
    const source = fixture
      ? { kind: "fixture" as const, bytes: readDocument(required("fixture")) }
      : pin();
    const files = freezeCandidate({ authoring: readDocument(required("authoring")), source });
    return writeCandidate(output(), files);
  }
  const {
    header,
    execution,
    candidate: { body },
  } = candidate();
  return {
    schemaVersion: 1,
    operation,
    purpose: header.purpose,
    candidateDigest: header.candidateDigest,
    sourceBatchId: header.sourceBatchId,
    ledgerDigest: body.source.ledgerDigest,
    executionDigest: body.build.executionDigest,
    planDigest: body.build.planDigest,
    prints: execution.prints.length,
  };
}
try {
  const release = [
    "sign-release",
    "register",
    "approve",
    "reject",
    "activate",
    "stop",
    "revoke",
    "receipt",
  ];
  const result =
    operation === "compare" || operation === "impact" || operation === "explain-match"
      ? await (await import("./audit/cli.js")).runAudit(operation, args)
      : operation && release.includes(operation)
        ? await (await import("./release/cli.js")).runRelease(operation, args)
        : run();
  console.log(JSON.stringify(result));
} catch (e) {
  console.error(
    JSON.stringify({
      schemaVersion: 1,
      operation,
      error: e instanceof Error ? e.message : "Invalid request",
    }),
  );
  process.exitCode = 1;
}
