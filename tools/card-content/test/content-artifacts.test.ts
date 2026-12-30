import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { readPackage } from "@open-poke-dojo/cards";
import { sha256 } from "../src/hash.js";
import { authoringInput } from "../src/authoring.js";
import { runContentCli } from "./process.js";

const repo = resolve(import.meta.dirname, "../../..");
const starter = join(repo, "tools/card-content/examples/starter.json");
const frozen = join(repo, "content/packages");
const sample = join(frozen, "sample-1.json");
const source = join(repo, "content/source");

async function temporary(run: (cwd: string) => Promise<void> | void) {
  const cwd = mkdtempSync(join(tmpdir(), "opd-artifacts-"));
  if (dirname(resolve(cwd)) !== resolve(tmpdir())) throw Error("Unexpected temporary directory");
  try {
    await run(cwd);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test("fact shards are ordered, product-scoped, and cannot shadow a second source", () =>
  temporary((cwd) => {
    const dir = join(cwd, "eligibility", "facts");
    mkdirSync(dir, { recursive: true });
    for (const folder of ["cards", "formats", "presets"]) mkdirSync(join(cwd, folder));
    writeFileSync(join(cwd, "release.json"), '{"version":"shards"}');
    writeFileSync(join(cwd, "reviewed-definitions.json"), "[]");
    writeFileSync(join(cwd, "eligibility", "policies.json"), "[]");
    const row = (printId: string, product: string) => ({ printId, facts: { product } });
    writeFileSync(join(dir, "S2.ndjson"), JSON.stringify(row("cn:2", "S2")));
    const s1 = join(dir, "S1.ndjson");
    writeFileSync(s1, JSON.stringify(row("cn:1", "S1")) + "\r\n");
    expect(authoringInput(cwd)).toMatchObject({
      eligibility: { facts: [row("cn:1", "S1"), row("cn:2", "S2")] },
    });
    writeFileSync(s1, '{"facts":{"product":"S1"},"printId":1,"printId":2}');
    expect(() => authoringInput(cwd)).toThrow(/duplicate key/);
    writeFileSync(s1, JSON.stringify(row("cn:1", "S2")));
    expect(() => authoringInput(cwd)).toThrow(/FACT_PRODUCT/);
    writeFileSync(join(cwd, "eligibility", "facts.json"), "[]");
    expect(() => authoringInput(cwd)).toThrow(/AMBIGUOUS_FACTS/);
  }));

test("default artifact directory, byte-exact idempotency and refusal to overwrite", () =>
  temporary(async (cwd) => {
    const build = () => runContentCli(cwd, "build", "--input", starter);
    const first = await build();
    expect(first.status, first.stderr).toBe(0);
    const out = join("artifacts", "packages", "sample-v4.json");
    const builtBytes = readFileSync(join(cwd, out));
    const parsed = JSON.parse(builtBytes.toString("utf8"));
    expect(parsed.schemaVersion).toBe(4);
    expect(JSON.parse(first.stdout)).toEqual({
      version: "sample-v4",
      sha256: parsed.sha256,
      out,
    });
    expect(readPackage(builtBytes, sha256).profiles.standard!.content).toEqual({
      ...readPackage(readFileSync(sample), sha256).profiles.standard!.content,
      version: "sample-v4",
    });
    expect(await build()).toEqual(first);
    const changed = Buffer.from("modified artifact");
    writeFileSync(join(cwd, out), changed);
    const rejected = await build();
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain("Output already exists with different bytes");
    expect(readFileSync(join(cwd, out))).toEqual(changed);
  }));

test("explicit output creates nested folders and preserves the old stdout contract", () =>
  temporary(async (cwd) => {
    const out = join("custom", "nested", "pkg.json");
    const first = await runContentCli(cwd, "build", "--input", starter, "--out", out);
    expect(first.status, first.stderr).toBe(0);
    const builtBytes = readFileSync(join(cwd, out));
    const parsed = JSON.parse(builtBytes.toString("utf8"));
    expect(parsed.schemaVersion).toBe(4);
    expect(JSON.parse(first.stdout)).toEqual({
      version: "sample-v4",
      sha256: parsed.sha256,
    });
    expect(readPackage(builtBytes, sha256).profiles.standard!.content).toEqual({
      ...readPackage(readFileSync(sample), sha256).profiles.standard!.content,
      version: "sample-v4",
    });
  }));

test("the expanded release cannot overwrite the M7.19ab package", () => {
  const release = JSON.parse(readFileSync(join(source, "release.json"), "utf8"));
  expect(release.version).not.toBe("cn-multi-7.6-m7.19ab");
});

test(
  "check-source verifies the real source and refuses stale or invalid source without writing files",
  () =>
    temporary(async (cwd) => {
      const before = readFileSync(join(source, "authoring.lock.json"));
      const checked = await runContentCli(cwd, "check-source", "--input", source);
      expect(checked.status, checked.stderr).toBe(0);
      const { version } = JSON.parse(readFileSync(join(source, "release.json"), "utf8"));
      expect(JSON.parse(checked.stdout)).toMatchObject({
        version,
        sha256: expect.stringMatching(/^[0-9a-f]{64}$/u),
      });
      expect(readFileSync(join(source, "authoring.lock.json"))).toEqual(before);
      expect(existsSync(join(cwd, "artifacts"))).toBe(false);

      const copy = join(cwd, "source");
      cpSync(source, copy, { recursive: true });
      const lock = join(copy, "authoring.lock.json");
      const release = join(copy, "release.json");
      writeFileSync(lock, "{}");
      const stale = await runContentCli(cwd, "check-source", "--input", copy);
      expect(stale.status).not.toBe(0);
      expect(stale.stderr).toContain("STALE_AUTHORING_LOCK");
      expect(readFileSync(lock, "utf8")).toBe("{}");

      writeFileSync(lock, before);
      writeFileSync(release, "{}");
      const illegal = await runContentCli(cwd, "check-source", "--input", copy);
      expect(illegal.status).not.toBe(0);
      expect(readFileSync(release, "utf8")).toBe("{}");
      expect(existsSync(join(cwd, "artifacts"))).toBe(false);
    }),
  120_000,
);

// Exercise the same pure guard loaded by health:check, without importing a .mjs file
// into the TypeScript declaration build or mutating the real fixtures for negative cases.
function guard(dir: string): { checked: number; errors: string[] } {
  const module = pathToFileURL(join(repo, "scripts/check-frozen-content-packages.mjs")).href;
  const result = execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `import {checkFrozenContentPackages} from ${JSON.stringify(module)}; console.log(JSON.stringify(checkFrozenContentPackages(process.argv[1])));`,
      dir,
    ],
    { encoding: "utf8", windowsHide: true },
  );
  return JSON.parse(result);
}
test("frozen package boundary allows the nine fixtures and rejects extras, oversized or missing entries", () =>
  temporary((cwd) => {
    expect(guard(frozen)).toEqual({ checked: 9, errors: [] });
    const dir = join(cwd, "frozen");
    cpSync(frozen, dir, { recursive: true });
    expect(guard(dir)).toEqual({ checked: 9, errors: [] });

    writeFileSync(join(dir, "new.json"), "{}");
    const extra = guard(dir);
    expect(extra.errors).toHaveLength(1);
    expect(extra.errors[0]).toContain("artifacts/packages/");
    rmSync(join(dir, "new.json"));

    const sampleCopy = join(dir, "sample-1.json");
    writeFileSync(sampleCopy, Buffer.alloc(200 * 1024));
    expect(guard(dir).errors).toEqual([]);
    writeFileSync(sampleCopy, Buffer.alloc(200 * 1024 + 1));
    expect(guard(dir).errors[0]).toContain("exceeds 200 KiB");
    rmSync(sampleCopy);
    expect(guard(dir).errors).toContain("Missing frozen content package: sample-1.json");
    mkdirSync(sampleCopy);
    expect(guard(dir).errors).toContain(
      "Frozen content package must be a regular file: sample-1.json",
    );
  }));

test("release preflight defaults to the archived source and requires a Git package only for frozen versions", () => {
  const script = readFileSync(join(repo, "scripts/release/build.sh"), "utf8");
  expect(script).toContain('git show "$commit:content/source/release.json"');
  expect(script).toContain("version=${1:-$source_version}");
  const gate = script.match(
    /if \[\[ \$version == "\$source_version" \]\]; then\r?\n([\s\S]*?)\r?\nelse\r?\n([\s\S]*?)\r?\nfi/u,
  );
  const frozenRead = 'git cat-file -e "$commit:content/packages/$version.json"';
  expect(gate?.[1]).toContain("content_mode=source");
  expect(gate?.[1]).toContain('git cat-file -e "$commit:content/source/authoring.lock.json"');
  expect(gate?.[1]).not.toContain(frozenRead);
  expect(gate?.[2]).toContain("content_mode=frozen");
  expect(gate?.[2]).toContain(frozenRead);
  expect(script.split(frozenRead)).toHaveLength(2);
  const compile = script.indexOf(
    'node tools/card-content/dist/cli.js build --input content/source --out "$pkg"',
  );
  expect(compile).toBeGreaterThan(script.indexOf('git archive "$commit"'));
  expect(compile).toBeGreaterThan(script.indexOf("pnpm -r run build"));
  expect(
    script.indexOf('node tools/card-content/dist/cli.js check --input "$pkg"'),
  ).toBeGreaterThan(compile);
  expect(script).toContain('cp "$pkg" "$bundle/content/package.json"');
  expect(script).toContain("JSON.parse(content).version !== contentVersion");
  const workflow = readFileSync(join(repo, ".github/workflows/linux-release.yml"), "utf8");
  for (const paths of ["content/source/**", "content/packages/**", "tools/card-content/**"])
    expect(workflow).toContain('"' + paths + '"');
  expect(workflow).toMatch(
    /content_version:\s+description:[^\r\n]+\s+default: ""\s+required: false/u,
  );
  expect(workflow).toContain('bash scripts/release/build.sh "${CONTENT_VERSION}"');
});
