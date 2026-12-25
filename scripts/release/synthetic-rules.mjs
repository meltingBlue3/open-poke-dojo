// Deliberately opt-in and outside the uploaded release. Freeze the benchmark
// seed, never force the current (possibly larger-than-JSON) source into a monolith.
import { readFileSync } from "node:fs";
import { makeBody } from "../rule-package-bench/fixture.mjs";
import { buildIndexedPackage } from "../../tools/card-content/dist/indexed-build.js";

const source = JSON.parse(
  readFileSync(new URL("../../content/packages/cn-multi-7.3-d.json", import.meta.url)),
);
const [out] = process.argv.slice(2);
if (!out) throw Error("Expected a fresh directory for the staged scale rehearsal");
await buildIndexedPackage(makeBody(source, "9378"), out);
