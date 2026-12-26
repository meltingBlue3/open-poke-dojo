import { z } from "zod";
type SourceEntry = { uri: string; revision: string; locator?: string | undefined };
type SourceMap = Record<string, SourceEntry>;
type RawPrint = {
  printId: number;
  gameplayId: string;
  setCode?: string;
  collectorNumber?: string;
};
const exceptionGroup = z.strictObject({
  source: z.string().min(1),
  setCode: z.string().min(1),
  printRanges: z.array(z.string().min(1)).min(1),
  locator: z.string().min(1).optional(),
});
const citation = exceptionGroup.pick({ source: true, locator: true });
type ExceptionGroup = z.infer<typeof exceptionGroup>;

function sourceEntry(sources: SourceMap, id: string) {
  if (!Object.hasOwn(sources, id)) throw Error("UNKNOWN_EVIDENCE_SOURCE: " + id);
  return sources[id]!;
}

function expandCitation(raw: unknown, sources: SourceMap): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.source !== "string") return raw;
  citation.parse(obj);
  const entry = sourceEntry(sources, obj.source);
  const locator = typeof obj.locator === "string" ? obj.locator : entry.locator;
  if (!locator) throw Error("MISSING_CITATION_LOCATOR: " + obj.source);
  return { uri: entry.uri, revision: entry.revision, locator };
}

function parseRanges(ranges: string[], limit: number): number[] {
  const ids: number[] = [];
  for (const row of ranges) {
    for (const value of row.split(",")) {
      const part = value.trim();
      const match = /^([1-9]\d*)(?:\.\.([1-9]\d*))?$/u.exec(part);
      const start = Number(match?.[1]),
        end = Number(match?.[2] ?? start);
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        end < start ||
        end - start + 1 > limit - ids.length
      )
        throw Error("INVALID_PRINT_RANGE: " + part);
      for (let n = start; n <= end; n++) ids.push(n);
    }
  }
  return ids;
}

function expandExceptionGroups(
  groups: ExceptionGroup[],
  printsById: Map<number, RawPrint>,
  sources: SourceMap,
) {
  const expanded: Record<string, unknown>[] = [];
  for (const group of groups) {
    const entry = sourceEntry(sources, group.source);
    for (const printId of parseRanges(group.printRanges, printsById.size - expanded.length)) {
      const p = printsById.get(printId);
      if (!p) throw Error("UNKNOWN_EXCEPTION_PRINT: " + printId);
      if (p.setCode !== group.setCode || !p.collectorNumber)
        throw Error("STALE_EXCEPTION_GROUP_SET: " + printId);
      expanded.push({
        printId,
        gameplayId: p.gameplayId,
        setCode: p.setCode,
        collectorNumber: p.collectorNumber,
        evidence: {
          uri: entry.uri,
          revision: entry.revision,
          locator: group.locator ?? `${p.setCode} print ${printId} / ${p.collectorNumber}`,
        },
      });
    }
  }
  return expanded;
}

function expandFormat(
  raw: unknown,
  printsById: Map<number, RawPrint>,
  sources: SourceMap,
): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const f = { ...(raw as Record<string, unknown>) };
  if (!f.membership || typeof f.membership !== "object" || Array.isArray(f.membership)) return f;
  const m = { ...(f.membership as Record<string, unknown>) };
  if (m.evidence) m.evidence = expandCitation(m.evidence, sources);
  if (Array.isArray(m.exceptions)) {
    m.exceptions = m.exceptions.map((ex) => {
      if (!ex || typeof ex !== "object" || Array.isArray(ex)) return ex;
      const item = { ...(ex as Record<string, unknown>) };
      if (item.evidence) item.evidence = expandCitation(item.evidence, sources);
      return item;
    });
  }
  if (Array.isArray(m.exceptionGroups)) {
    const grouped = expandExceptionGroups(
      exceptionGroup.array().parse(m.exceptionGroups),
      printsById,
      sources,
    );
    const existing = z.array(z.unknown()).parse(m.exceptions ?? []);
    m.exceptions = [...existing, ...grouped];
    delete m.exceptionGroups;
  }
  f.membership = m;
  return f;
}

function expandFactEntry(raw: unknown, sources: SourceMap): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const entry = { ...(raw as Record<string, unknown>) };
  if (!entry.facts || typeof entry.facts !== "object" || Array.isArray(entry.facts)) return entry;
  const facts = { ...(entry.facts as Record<string, unknown>) };
  if (Array.isArray(facts.evidence)) {
    facts.evidence = facts.evidence.map((e) => expandCitation(e, sources));
  }
  if (facts.release && typeof facts.release === "object" && !Array.isArray(facts.release)) {
    const rel = { ...(facts.release as Record<string, unknown>) };
    if (rel.evidence) rel.evidence = expandCitation(rel.evidence, sources);
    facts.release = rel;
  }
  if (
    facts.practiceProduct &&
    typeof facts.practiceProduct === "object" &&
    !Array.isArray(facts.practiceProduct)
  ) {
    const prod = { ...(facts.practiceProduct as Record<string, unknown>) };
    if (Array.isArray(prod.evidence)) {
      prod.evidence = prod.evidence.map((e) => expandCitation(e, sources));
    }
    facts.practiceProduct = prod;
  }
  entry.facts = facts;
  return entry;
}

export function expandFactEntries(facts: unknown[], sources: SourceMap) {
  return facts.map((entry) => expandFactEntry(entry, sources));
}

export function expandAuthoringBundle(
  bundle: {
    prints: unknown[];
    formats: unknown[];
    eligibility: { policies: unknown[]; facts: unknown[] };
  },
  sources: SourceMap,
) {
  const printsById = new Map<number, RawPrint>();
  for (const p of bundle.prints) {
    if (
      p &&
      typeof p === "object" &&
      !Array.isArray(p) &&
      typeof (p as RawPrint).printId === "number"
    )
      printsById.set((p as RawPrint).printId, p as RawPrint);
  }
  return {
    ...bundle,
    formats: bundle.formats.map((f) => expandFormat(f, printsById, sources)),
    eligibility: {
      policies: bundle.eligibility.policies,
      facts: expandFactEntries(bundle.eligibility.facts, sources),
    },
  };
}
