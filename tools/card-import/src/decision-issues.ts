import { sha256Hex } from "./snapshot.js";
import type { ReviewIssue, NormalizedPrintArchive } from "./types.js";
/**
 * Deduplicate granular Findings into ReviewIssues WITHOUT collapsing distinct slots on one print
 * (e.g., print 507 two missing-cost slots) or two distinct reasons on one slot (e.g., print 2752 E3010, P27).
 */
export function buildReviewIssues(archives: readonly NormalizedPrintArchive[]): ReviewIssue[] {
  const byIssueKey = new Map<
    string,
    {
      proposition: string;
      code: string;
      printIds: Set<number>;
      slotKeys: Set<string>;
      findingKeys: Set<string>;
      status: ReviewIssue["status"];
    }
  >();

  for (const arch of archives) {
    for (const f of arch.findings) {
      const slot = arch.rawSlots.find((s) => s.slotKey === f.slotKey);
      const status = arch.resolvedFindingKeys.includes(f.findingKey)
        ? "resolved_by_decision"
        : "open";
      const evidence = sha256Hex(
        JSON.stringify([
          arch.reviewContext,
          slot,
          f.fieldPath,
          f.rawValue,
          f.message,
          status,
          arch.decisionApplications.filter(
            (app) =>
              app.slotKey === f.slotKey && (f.slotKey !== null || app.fieldPath === f.fieldPath),
          ),
        ]),
      );
      const issueKey = [f.code, f.slotKey ?? "print:" + f.printId, evidence].join("::");
      let entry = byIssueKey.get(issueKey);
      if (!entry) {
        entry = {
          proposition: `${f.code} on ${f.slotKey ?? `print ${f.printId}`}`,
          code: f.code,
          printIds: new Set(),
          slotKeys: new Set(),
          findingKeys: new Set(),
          status,
        };
        byIssueKey.set(issueKey, entry);
      }
      entry.printIds.add(f.printId);
      if (f.slotKey) entry.slotKeys.add(f.slotKey);
      entry.findingKeys.add(f.findingKey);
    }
  }

  return [...byIssueKey.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([issueKey, v]) => ({
      issueKey,
      proposition: v.proposition,
      code: v.code,
      memberPrintIds: [...v.printIds].sort((a, b) => a - b),
      memberSlotKeys: [...v.slotKeys].sort(),
      findingKeys: [...v.findingKeys].sort(),
      status: v.status,
    }));
}
