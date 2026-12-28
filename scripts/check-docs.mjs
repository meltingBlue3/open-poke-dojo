import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = path.resolve(import.meta.dirname, "..");
const SPECS_DIR = path.join(ROOT, "docs", "specs", "battle-rules");
const REFERENCE_DIR = path.join(ROOT, "docs", "reference");
const ARCHIVE_MILESTONES_DIR = path.join(ROOT, "docs", "archive", "milestones");

// Completed wave/milestone ledgers belong under docs/archive/milestones/.
// Keep only active SSoTs in docs/reference/; explicitly allowlist any still-active gap audit ledger.
const MILESTONE_LEDGER_RE = /(?:^|-)m\d+[a-z0-9]*\.md$|(?:^|[-_])w\d+[a-z0-9]*\.md$/iu;
const ACTIVE_MILESTONE_REFERENCE_ALLOWLIST = new Set(["std-gap-audit-m718.md"]);

const EMOJI_RE = /[\u{1F300}-\u{1F9FF}\u{1FA00}-\u{1FAFF}\u2600-\u26FF\u2700-\u27BF]/u;
const IMPL_TERMS = [
  "React",
  "Vite",
  "Fastify",
  "Socket.IO",
  "PostgreSQL",
  "Drizzle",
  "Redis",
  "Tailwind",
  "Zustand",
  "TypeScript",
  "JSONB",
  "SQLite",
];

function walkFiles(dir, predicate, results = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (
      entry.name === "node_modules" ||
      entry.name === ".git" ||
      entry.name === "dist" ||
      entry.name === "artifacts" ||
      entry.name === ".scratch"
    ) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, predicate, results);
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

/** Minimal pure-Node ZIP entry reader (supports stored=0 and deflate=8). */
function readZipEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  const entries = new Map();
  let offset = 0;
  while (offset + 30 <= buf.length) {
    if (buf.readUInt32LE(offset) !== 0x04034b50) break;
    const method = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const compData = buf.subarray(dataStart, dataStart + compSize);
    const raw = method === 0 ? compData : method === 8 ? zlib.inflateRawSync(compData) : null;
    if (raw === null) throw new Error(`Unsupported ZIP compression method ${method} for ${name}`);
    entries.set(name, raw);
    offset = dataStart + compSize;
  }
  return entries;
}

const errors = [];
const mdFiles = walkFiles(ROOT, (p) => p.endsWith(".md")).sort();

const anchorsByFile = new Map();
for (const f of mdFiles) {
  const txt = fs.readFileSync(f, "utf8");
  const anchors = new Set();
  for (const m of txt.matchAll(/<a\s+id=["']([^"']+)["']/g)) {
    anchors.add(m[1]);
  }
  anchorsByFile.set(path.resolve(f), anchors);
}

let totalLinks = 0;
let checkedAnchors = 0;

for (const f of mdFiles) {
  const rel = path.relative(ROOT, f).replaceAll("\\", "/");
  const txt = fs.readFileSync(f, "utf8");
  const isFrozenSpec = rel.startsWith("docs/specs/battle-rules/");

  if (rel === "AGENTS.md") {
    const lineCount = txt.split(/\r?\n/).length;
    if (lineCount > 150) {
      errors.push(`AGENTS.md exceeds 150 lines (${lineCount})`);
    }
  }

  if (rel === "CONTEXT.md") {
    for (const term of IMPL_TERMS) {
      const re = new RegExp(`\\b${term.replace(".", "\\.")}\\b`);
      if (re.test(txt)) {
        errors.push(`CONTEXT.md must remain free of implementation term: ${term}`);
      }
    }
  }

  if (!isFrozenSpec && EMOJI_RE.test(txt)) {
    errors.push(`${rel}: contains forbidden Emoji character (Zero-Emoji rule)`);
  }

  for (const stale of [
    "01a275e3-ba3c-7ab1-9361-40340a80d165",
    ".scratch/battle-rules",
    "serene-grace",
  ]) {
    if (txt.includes(stale)) {
      errors.push(`${rel}: contains stale external path string '${stale}'`);
    }
  }

  const noCode = txt.replace(/```[\s\S]*?```/g, "").replace(/`[^`]+`/g, "");
  for (const m of noCode.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) {
    const href = m[2].trim();
    if (/^(https?:|mailto:)/.test(href)) continue;
    totalLinks += 1;

    let targetFile;
    let frag = null;
    if (href.startsWith("#")) {
      targetFile = path.resolve(f);
      frag = href.slice(1);
    } else {
      const [filePart, hashPart] = href.split("#", 2);
      targetFile = path.resolve(path.dirname(f), filePart);
      frag = hashPart ?? null;
      if (!fs.existsSync(targetFile)) {
        errors.push(`${rel}: broken link -> ${href}`);
        continue;
      }
    }

    if (frag && targetFile.endsWith(".md")) {
      checkedAnchors += 1;
      const anchors = anchorsByFile.get(targetFile) ?? new Set();
      if (!anchors.has(frag)) {
        const tgtTxt = fs.readFileSync(targetFile, "utf8");
        const slugs = new Set();
        for (const hm of tgtTxt.matchAll(/^#{1,6}\s+(.+)$/gm)) {
          const slug = hm[1]
            .trim()
            .toLowerCase()
            .replace(/[^\w\u4e00-\u9fff -]/g, "")
            .replaceAll(" ", "-");
          slugs.add(slug);
        }
        if (!slugs.has(frag.toLowerCase())) {
          errors.push(`${rel}: broken anchor -> ${href}`);
        }
      }
    }
  }
}

// Verify docs/reference/ vs docs/archive/milestones/ separation.
let archivedMilestones = 0;
if (!fs.existsSync(ARCHIVE_MILESTONES_DIR)) {
  errors.push("Missing archive directory: docs/archive/milestones/");
} else {
  archivedMilestones = fs
    .readdirSync(ARCHIVE_MILESTONES_DIR)
    .filter((name) => name.endsWith(".md")).length;
}
const referenceFiles = fs.existsSync(REFERENCE_DIR)
  ? fs.readdirSync(REFERENCE_DIR).filter((name) => name.endsWith(".md"))
  : [];
for (const name of referenceFiles) {
  if (MILESTONE_LEDGER_RE.test(name) && !ACTIVE_MILESTONE_REFERENCE_ALLOWLIST.has(name)) {
    errors.push(
      `docs/reference/${name}: completed milestone/wave ledger must live in docs/archive/milestones/ (see docs/how-to/maintain-docs.md).`,
    );
  }
}
for (const allowed of ACTIVE_MILESTONE_REFERENCE_ALLOWLIST) {
  if (!referenceFiles.includes(allowed)) {
    errors.push(
      `Stale ACTIVE_MILESTONE_REFERENCE_ALLOWLIST entry in scripts/check-docs.mjs: ${allowed}`,
    );
  }
}

// Verify 16/16 SHA-256 baseline source hashes in 09-rule-coverage.json
const covPath = path.join(SPECS_DIR, "data", "09-rule-coverage.json");
const cov = JSON.parse(fs.readFileSync(covPath, "utf8"));
const zipEntries = readZipEntries(path.join(SPECS_DIR, "data", "09-spec-baseline-1.0.zip"));
let verifiedHashes = 0;
for (const [k, expected] of Object.entries(cov.meta.sources)) {
  const raw =
    k === "06-battle-timing.md" || k === "07-effect-spec.md" || k === "08-battle-state.md"
      ? zipEntries.get(k)
      : fs.readFileSync(path.join(SPECS_DIR, k));
  if (!raw) {
    errors.push(`SHA-256 source missing: ${k}`);
    continue;
  }
  const actual = crypto.createHash("sha256").update(raw).digest("hex");
  if (actual !== expected) {
    errors.push(`SHA-256 mismatch for ${k}: expected ${expected}, got ${actual}`);
  } else {
    verifiedHashes += 1;
  }
}

// Zero-Emoji scan across authored TypeScript source files
const tsFiles = walkFiles(ROOT, (p) => p.endsWith(".ts") || p.endsWith(".tsx"));
for (const f of tsFiles) {
  const rel = path.relative(ROOT, f).replaceAll("\\", "/");
  const txt = fs.readFileSync(f, "utf8");
  if (EMOJI_RE.test(txt)) {
    errors.push(`${rel}: contains forbidden Emoji character (Zero-Emoji rule)`);
  }
}

console.log(
  `docs:check scanned ${mdFiles.length} Markdown files (${totalLinks} internal links, ${checkedAnchors} anchors, ${referenceFiles.length} active reference docs, ${archivedMilestones} archived milestone ledgers), ${tsFiles.length} TS files, verified ${verifiedHashes}/${Object.keys(cov.meta.sources).length} baseline SHA-256 hashes.`,
);

if (errors.length > 0) {
  console.error(`docs:check FAILED with ${errors.length} error(s):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log("docs:check PASSED.");
