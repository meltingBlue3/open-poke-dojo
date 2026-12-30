import { compileEligibility } from "@open-poke-dojo/format-policy";
import { validateAlignedFormatEra } from "./eras.js";
import {
  get,
  index,
  type Profile,
  type Print,
  type Preset,
  type Practice,
  type MembershipInput,
} from "./membership-input.js";

type Membership = Profile["membership"];
type Overrides = NonNullable<Profile["definitionOverrides"]>;
type Policy = MembershipInput["policies"] extends Map<string, infer V> ? V : never;

export type Evaluators = Map<string, ReturnType<typeof compileEligibility>>;

function practiceMembers(
  format: string,
  basis: Practice,
  presets: Map<string, Preset>,
  prints: Map<string, Print>,
) {
  const members = new Map<string, string[]>();
  const admit = (id: string, reason: string) =>
    members.set(id, [...(members.get(id) ?? []), reason].sort());
  for (const roster of index(basis.rosters, (r) => r, "ROSTER_REVIEW").values()) {
    const p = get(presets, roster, "PRESET");
    if (p.format !== format) throw Error("CROSS_FORMAT_ROSTER: " + p.id);
    for (const c of p.cards) {
      get(prints, c.printId, "ROSTER_PRINT");
      admit(c.printId, p.id);
    }
  }
  for (const e of index(basis.exceptions, (e) => e.printId, "PRACTICE_EXCEPTION").values()) {
    const p = get(prints, e.printId, "EXCEPTION_PRINT");
    if (
      p.gameplayId !== e.gameplayId ||
      p.setCode !== e.setCode ||
      p.collectorNumber !== e.collectorNumber
    )
      throw Error("STALE_EXCEPTION_IDENTITY: " + p.printId);
    if (members.has(p.printId)) throw Error("REDUNDANT_PRACTICE_EXCEPTION: " + p.printId);
    admit(p.printId, "exception:" + p.printId);
  }
  return members;
}

function validateOverrides(definitionOverrides: Overrides, { revisions, ready }: MembershipInput) {
  const overrides = index(definitionOverrides, (b) => b.gameplayId, "OVERRIDE");
  for (const b of overrides.values()) {
    const rev = get(revisions, b.definitionId, "DEFINITION");
    if (rev.gameplayId !== b.gameplayId)
      throw Error("DEFINITION_OWNER_MISMATCH: " + b.definitionId);
    if (!ready.has(b.definitionId)) throw Error("UNREVIEWED_OVERRIDE: " + b.definitionId);
  }
  return overrides;
}
function preparePolicy(
  m: Membership,
  { policyKey, policies, factsByKey, facts }: MembershipInput,
  evaluators: Evaluators,
) {
  const k = policyKey(m.policyId, m.revision);
  const policy = m.kind === "source-policy" ? get(policies, k, "POLICY_REVISION") : undefined;
  if (policy && !evaluators.has(k)) {
    for (const link of policy.practiceReprints) {
      const a = factsByKey.get(link.print.key),
        w = factsByKey.get(link.witness.key);
      if (a && w && a.gameplayId !== w.gameplayId)
        throw Error("REPRINT_GAMEPLAY_MISMATCH: " + link.id);
    }
    if (facts.length) evaluators.set(k, compileEligibility(policy, facts));
  }
  return { k, policy };
}
function publishedPracticePool(
  m: Membership,
  id: string,
  policy: Policy | undefined,
  { rest, factsByKey }: MembershipInput,
) {
  let publishedPool: Set<string> | undefined;
  if (m.kind === "source-policy" && m.presetPracticePool) {
    if (m.mode !== "practice") throw Error("PRESET_POOL_REQUIRES_PRACTICE: " + id);
    publishedPool = new Set(
      rest.presets.filter((p) => p.format === id).flatMap((p) => p.cards.map((c) => c.printId)),
    );
    for (const link of policy!.practiceReprints) {
      const subject = factsByKey.get(link.print.key);
      const witness = factsByKey.get(link.witness.key);
      if (subject && witness && publishedPool.has(subject.printId))
        publishedPool.add(witness.printId);
    }
  }
  return publishedPool;
}

export function prepareFormat(profile: Profile, input: MembershipInput, evaluators: Evaluators) {
  const { membership: m, definitionOverrides = [], ...format } = profile;
  validateAlignedFormatEra(format);
  const { id } = format;
  const { presets, prints } = input;
  const overrides = validateOverrides(definitionOverrides, input);
  const { k, policy } = preparePolicy(m, input, evaluators);
  const pool = m.kind === "reviewed-practice" ? practiceMembers(id, m, presets, prints) : undefined;
  const publishedPool = publishedPracticePool(m, id, policy, input);
  return { m, format, id, overrides, k, policy, pool, publishedPool };
}
