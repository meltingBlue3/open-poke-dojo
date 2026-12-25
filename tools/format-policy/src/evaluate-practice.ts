import type { Policy, PrintFacts } from "./model.js";
import {
  activeMatches,
  banAssessment,
  finding,
  inWindow,
  physical,
  tag,
  type Finding,
  type Verdict,
} from "./evaluate-physical.js";

/** A catalogue join is sufficient only for the named practice projection,
 * never for rewriting the physical finding or recursively resolving a proxy. */
export function practiceProductFacts(
  policy: Policy,
  p: PrintFacts,
  on: string,
): PrintFacts | undefined {
  const product = p.practiceProduct;
  if (
    !product ||
    p.release ||
    !inWindow(policy.window, on) ||
    p.region !== policy.region ||
    p.language !== policy.language
  )
    return undefined;
  return {
    ...p,
    evidence: [...p.evidence, ...product.evidence],
    ...(p.series || !product.series ? {} : { series: product.series }),
    ...(p.abilities && product.completeAbilities
      ? { abilities: { ...p.abilities, complete: true } }
      : {}),
    release: { kind: "on", date: product.saleOn, evidence: product.evidence[0]! },
  };
}
type Link = Policy["practiceReprints"][number];
export type PracticeWitness = {
  key: string;
  revision: string;
  physicalVerdict: Verdict;
  reason: string;
};

function catalogAssessment(
  policy: Policy,
  p: PrintFacts,
  witness: PrintFacts,
  on: string,
  link: Link,
  w: Finding,
) {
  const dates = link.catalogWitness;
  const catalog =
    dates &&
    w.reason === "release_unconfirmed" &&
    p.name !== undefined &&
    p.name === witness.name &&
    witness.mark !== undefined &&
    witness.mark !== null &&
    dates.subjectSaleOn > on &&
    dates.witnessSaleOn <= on &&
    p.practiceProduct?.saleOn === dates.subjectSaleOn &&
    witness.practiceProduct?.saleOn === dates.witnessSaleOn &&
    practiceProductFacts(policy, p, on)
      ? practiceProductFacts(policy, witness, on)
      : undefined;
  return catalog && tag(physical(policy, catalog, on), catalog, policy);
}

function verifiedWitness(
  policy: Policy,
  p: PrintFacts,
  witness: PrintFacts,
  on: string,
  link: Link,
) {
  // Existing practice reprints still require a strictly legal witness.
  // The exceptional later-art route uses the exact catalogue dates pinned
  // by this link and only a directly evaluated eligible old print.
  const w = tag(physical(policy, witness, on), witness, policy);
  const c = catalogAssessment(policy, p, witness, on, link, w);
  const viaCatalog = c?.verdict === "legal";
  const verified = link.catalogWitness ? viaCatalog : w.verdict === "legal";
  const findingBasis = viaCatalog ? c : w;
  const practiceWitness: PracticeWitness = {
    key: witness.key,
    revision: witness.revision,
    physicalVerdict: w.verdict,
    reason: w.reason,
  };
  const decision = tag(
    {
      verdict: verified ? "legal" : "unknown",
      reason: verified
        ? viaCatalog
          ? "reviewed_catalog_practice_reprint"
          : "verified_practice_reprint"
        : link.catalogWitness
          ? "catalog_witness_not_reviewed"
          : "witness_not_strictly_legal",
      missing: findingBasis.missing,
      clauseIds: [link.id, ...findingBasis.clauseIds].sort(),
      evidence: [
        link.evidence,
        ...findingBasis.evidence,
        ...(viaCatalog ? p.practiceProduct!.evidence : []),
      ],
    },
    p,
    policy,
  );
  return { decision, practiceWitness };
}

export function reprintAssessment(
  policy: Policy,
  byKey: Map<string, PrintFacts>,
  p: PrintFacts,
  on: string,
  strict: Finding,
): { decision: Finding; practiceWitness?: PracticeWitness } {
  if (
    ![
      "not_yet_released",
      "release_unconfirmed",
      "outside_closed_pool",
      "allow_list_partial",
      "missing_allow_facts",
    ].includes(strict.reason)
  )
    return { decision: strict };

  const scoped = policy.practiceReprints.filter(
    (x) => x.print.key === p.key && inWindow(x.window, on),
  );
  const link = scoped.find((x) => x.print.revision === p.revision);
  if (!scoped.length) return { decision: strict };
  const veto = banAssessment(activeMatches(policy, p, on), policy);
  const witness = link && byKey.get(link.witness.key);
  if (veto) return { decision: tag(veto, p, policy) };
  if (!link || !witness || witness.revision !== link.witness.revision) {
    const relevant = link ? [link] : scoped;
    return {
      decision: tag(
        {
          ...finding("unknown", "unverified_reprint_witness"),
          clauseIds: relevant.map((l) => l.id).sort(),
          evidence: relevant.map((l) => l.evidence),
        },
        p,
        policy,
      ),
    };
  }
  return verifiedWitness(policy, p, witness, on, link);
}

// A sale date belongs to the reviewed product cohort, not to the official
// print record. Reprint links must resolve on their own exact evidence; no
// silent fallback to the generic cohort projection if a reviewed link fails.
export function localPracticeAssessment(
  policy: Policy,
  p: PrintFacts,
  on: string,
  strict: Finding,
  decision: Finding,
): Finding {
  const local = practiceProductFacts(policy, p, on);
  if (!local) return decision;
  const veto = banAssessment(activeMatches(policy, local, on), policy);
  if (veto) return tag(veto, local, policy);
  if (
    decision.verdict === "legal" ||
    strict.reason === "banned" ||
    policy.practiceReprints.some((x) => x.print.key === p.key && inWindow(x.window, on))
  )
    return decision;
  const cohort = physical(policy, local, on);
  const reason =
    cohort.reason === "permitted"
      ? "reviewed_product_practice"
      : cohort.reason === "not_yet_released"
        ? "before_practice_product_sale"
        : cohort.reason;
  return tag({ ...cohort, reason }, local, policy);
}
