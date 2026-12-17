import { z } from "zod";
import type { FrozenSourceSnapshot, SourceScopeDeclaration } from "./types.js";

const nonempty = z.string().trim().min(1);
const integers = z.array(z.number().int().positive().safe());
const sha = z.string().regex(/^[a-f0-9]{64}$/u);
export const SourceScopeSchema = z
  .object({
    sourceSystem: nonempty,
    dataset: nonempty,
    region: nonempty,
    language: nonempty,
    scopeKind: z.enum(["full_snapshot", "subset_draft", "delta_changeset"]),
    completeCredential: z.boolean(),
    effectiveAt: z.string().datetime({ offset: true }),
    expectedSliceIds: z.array(nonempty).optional(),
    receivedSliceIds: z.array(nonempty).optional(),
    expectedCommodities: z.array(nonempty).optional(),
    parentSnapshotId: nonempty.nullable().optional(),
    withdrawnPrintIds: integers.optional(),
    attestation: z
      .object({
        sourceRevision: nonempty,
        reviewedBy: nonempty,
        printCount: z.number().int().nonnegative().safe(),
        printIdsSha256: sha,
        sevenColumnSha256: sha,
        approvedMatrixDiffSha256: sha.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

// Spec 13, source snapshot §5. This anchor applies to the archived CN snapshot only.
export const REFERENCE_09 = {
  sourceSystem: "wishlab-sqlite",
  dataset: "cards",
  region: "CN",
  language: "zh-CN",
  printCount: 21696,
  printIdsSha256: "9616cf3989d7efc2e970893944c7741885d5aac168b3aae2ff0bb67001ac292b",
  projection09Sha256: "ec8ec0e78deaf002a9c8e722985a79699727ca54cec91c9657b0fb01aaee6304",
  sevenColumnSha256: "ee423321b07620891d9b6336c661d1e2974b6d8a44a24a2f5c6cff1d8552d4df",
} as const;

export function sameCoverage(a: SourceScopeDeclaration, b: SourceScopeDeclaration): boolean {
  return (
    a.sourceSystem === b.sourceSystem &&
    a.dataset === b.dataset &&
    a.region === b.region &&
    a.language === b.language &&
    a.scopeKind === b.scopeKind &&
    JSON.stringify([...(a.expectedCommodities ?? [])].sort()) ===
      JSON.stringify([...(b.expectedCommodities ?? [])].sort())
  );
}

export function isReferenceSnapshot({ scope, digests, records }: FrozenSourceSnapshot): boolean {
  return (
    scope.sourceSystem === REFERENCE_09.sourceSystem &&
    scope.dataset === REFERENCE_09.dataset &&
    scope.region === REFERENCE_09.region &&
    scope.language === REFERENCE_09.language &&
    records.length === REFERENCE_09.printCount &&
    digests.printIdsSha256 === REFERENCE_09.printIdsSha256 &&
    digests.projection09Sha256 === REFERENCE_09.projection09Sha256 &&
    digests.sevenColumnSha256 === REFERENCE_09.sevenColumnSha256
  );
}
