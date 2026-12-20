import { and, eq, getTableColumns, sql } from "drizzle-orm";
import type { Channel } from "./authority.js";
import {
  contentCandidates as candidates,
  contentEvidence as evidence,
  contentChannels as channels,
  contentDecisions as decisions,
  contentAuthorizations as authorizations,
} from "./tables.js";
import type { Store } from "./events.js";

export function byChannel(c: Channel) {
  return and(
    eq(channels.region, c.region),
    eq(channels.language, c.language),
    eq(channels.format, c.format),
    eq(channels.mode, c.mode),
  );
}

export async function findMaterial(db: Store, candidateDigest: string, evidenceDigest: string) {
  const [row] = await db
    .select()
    .from(candidates)
    .innerJoin(evidence, eq(evidence.candidateDigest, candidates.candidateDigest))
    .where(
      and(
        eq(candidates.candidateDigest, candidateDigest),
        eq(evidence.evidenceDigest, evidenceDigest),
      ),
    );
  return row && { ...row.content_candidates, ...row.content_evidence };
}

export async function findDecision(db: Store, digest: string) {
  const [row] = await db
    .select({
      ...getTableColumns(decisions),
      decidedAt: sql<string>`to_char(${decisions.decidedAt} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`,
      authorized: authorizations.authorized,
    })
    .from(decisions)
    .leftJoin(authorizations, eq(decisions.decisionDigest, authorizations.decisionDigest))
    .where(eq(decisions.decisionDigest, digest));
  return row;
}
