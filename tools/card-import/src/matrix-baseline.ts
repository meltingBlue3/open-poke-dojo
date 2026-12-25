import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Pin the reviewed JSON independently of the path, file indentation and line endings.
// This authenticates the reference only. Source and archive membership are checked below.
export const MATRIX_DIGEST = "b75d5e471b06e2a5cf098be70270b128672e581d91af5a8a9bcb06ae8bfe84d4";

export interface Row {
  id: string;
  n: string;
  f: number;
  p: number;
  k?: string;
  t?: string;
  sentinel?: string;
  attribute?: number;
  cost?: string | null;
  dmg?: string | null;
  tags?: string[];
  direct?: string;
  gId?: string;
}

export type Entry = [number, string, string, string[], string[], string[], string | null];
interface Matrix {
  rows: Row[];
  variants: Row[];
  powers: Row[];
  noText: Row[];
  basic: Row[];
  printIndex: Entry[];
  gaps: { id: string; probe: string; lines: string[] }[];
  interactions: { id: string; examples: string[] }[];
  rules: { id: string; tags: string[] }[];
}

function candidateRefs(matrix: Matrix, rows: Row[]) {
  const refs = new Map<string, Set<string>>();
  function add(id: string, ...values: string[]) {
    const set = refs.get(id) ?? new Set<string>();
    for (const value of values) if (value) set.add(value);
    refs.set(id, set);
  }
  for (const row of rows) add(row.id, row.direct ?? "", row.gId ?? "", ...(row.tags ?? []));
  for (const rule of matrix.rules) add(rule.id, ...rule.tags);
  for (const gap of matrix.gaps) for (const id of gap.lines) add(id, gap.id, gap.probe);
  for (const pair of matrix.interactions) for (const id of pair.examples) add(id, pair.id);
  return refs;
}

export function loadMatrix09(path: string) {
  const matrix = JSON.parse(readFileSync(path, "utf8")) as Matrix;
  const digest = createHash("sha256").update(JSON.stringify(matrix)).digest("hex");
  return { matrix, digest };
}

// A matching surviving slot is not evidence that no other slot or rule box
// was omitted. Expose only the independently pinned per-print expectations.
export function readReviewedPrintIndex(path: string) {
  const { matrix, digest } = loadMatrix09(path);
  if (digest !== MATRIX_DIGEST) throw Error("Unrecognized reviewed 09 matrix");
  const entries = new Map(
    matrix.printIndex.map(
      ([id, name, category, members, signals, , mark]) =>
        [id, { name, category, members, signals, mark }] as const,
    ),
  );
  return { digest, lookup: (id: number) => entries.get(id) };
}

export function baseline(matrix: Matrix, digest: string) {
  const baselineMismatches: string[] = [];
  if (digest !== MATRIX_DIGEST) baselineMismatches.push(`unrecognized 09 baseline: ${digest}`);
  const rows = [
    ...matrix.rows,
    ...matrix.variants,
    ...matrix.noText,
    ...matrix.basic,
    ...matrix.powers,
  ];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const variantCounts = new Map<string, number>();
  for (const variant of matrix.variants) {
    const parent = variant.id.split(".")[0]!;
    variantCounts.set(parent, (variantCounts.get(parent) ?? 0) + variant.f);
  }
  for (const [id, total] of variantCounts) {
    const parent = byId.get(id);
    if (!parent || total !== parent.f)
      baselineMismatches.push(`${id}: inconsistent variant frequencies (${total})`);
  }
  if (byId.size !== rows.length) baselineMismatches.push("duplicate 09 catalog ID");
  const refs = candidateRefs(matrix, rows);
  const index = new Map(matrix.printIndex.map((entry) => [entry[0], entry]));
  if (index.size !== matrix.printIndex.length) baselineMismatches.push("duplicate 09 print");
  return { baselineMismatches, rows, byId, variantCounts, refs, index };
}
