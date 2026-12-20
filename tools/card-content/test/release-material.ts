import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canonicalBytes, parseCandidate, type Authoring } from "@open-poke-dojo/cards";
import { verifyCandidate } from "@open-poke-dojo/rule-audit";
import { freezeCandidate, inspectSource, sha256 } from "../src/index.js";
import { confirmedRecords } from "../src/source.js";
import { writeCandidate } from "../src/files.js";
import { writeEvidence } from "../src/evidence.js";
import { confirm } from "./confirmed-fixture.js";

export function releaseFixture(seed = confirm) {
  const root = mkdtempSync(join(tmpdir(), "opd-release-"));
  const close = () => rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  try {
    return { ...prepare(root, seed), close };
  } catch (e) {
    close();
    throw e;
  }
}

function prepare(root: string, seed: typeof confirm) {
  const paths = {
    store: join(root, "receipts"),
    inbox: join(root, "inbox"),
    archive: join(root, "archive"),
  };
  for (const dir of Object.values(paths)) mkdirSync(dir);
  const { batchId, manifestSha256 } = seed(paths.store);
  const source = {
    kind: "confirmed" as const,
    store: paths.store,
    confirmedBatchId: batchId,
    expectedManifestSha256: manifestSha256,
  };
  const prints = [1, 209, 881];
  const records = confirmedRecords(source, prints);
  const adopted = inspectSource(source, prints);
  function build(
    revision: string,
    previous?: { revision: string; candidateDigest: string },
    edit?: (a: Authoring) => void,
  ) {
    const spec: Authoring = JSON.parse(
      readFileSync(new URL("../examples/authoring.json", import.meta.url), "utf8"),
    );
    spec.identity = {
      ...spec.identity,
      purpose: "formal",
      packageSeries: "isolated",
      revision,
      predecessorDigest: previous?.candidateDigest ?? null,
      predecessorRevision: previous?.revision ?? null,
    };
    spec.entries.forEach(
      (row, i) => (row.sourceRecordSha256 = adopted.prints[i]!.sourceRecordSha256!),
    );
    edit?.(spec);
    const files = freezeCandidate({ authoring: canonicalBytes(spec), source });
    const parsed = parseCandidate(files, sha256);
    const { candidateDigest } = parsed.header;
    const evidence = verifyCandidate(
      files,
      {
        candidateDigest,
        operator: "isolated-tester",
        runId: "run-" + revision,
        recordedAt: "2026-12-15T01:00:00.000Z",
      },
      records,
    );
    writeCandidate(join(paths.inbox, candidateDigest), files);
    writeEvidence(join(paths.inbox, evidence.evidenceDigest), files, evidence);
    const pin = { candidateDigest, evidenceDigest: evidence.evidenceDigest, scope: spec.scope };
    return { ...pin, pin, parsed, evidence, files, revision };
  }
  return {
    paths,
    build,
  };
}
