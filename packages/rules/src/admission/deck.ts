import { boundedDefinition, unsupported } from "./support.js";
import { ENGINE_VERSION, validateDeck, type CardDefinition } from "@open-poke-dojo/engine";
import type {
  AdmissionCatalog,
  AdmissionContext,
  DeckSubmission,
  DeckAssessment,
  CorrectionPin,
  SlotReview,
} from "./types.js";
function instant(s: string) {
  return (
    typeof s === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString() === s
  );
}
type Decision = { key: string; pin: CorrectionPin };
function sameCost(a: number[] | undefined, b: number[] | undefined) {
  return !!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]);
}
function costMatches(
  c: AdmissionCatalog,
  printId: number,
  def: CardDefinition,
  slot: SlotReview,
  applied: Decision[],
) {
  const { source, slotId, correction: pin } = slot;
  const raw = c.prints[printId]!.attackSources?.[source];
  if (!slot.kind.endsWith("attack")) return !raw && !pin && !applied.length;
  const mon = def.category === "pokemon" ? def : def.asPokemon;
  const attacks = slot.kind === "grant_attack" ? def.grantedAttacks : mon?.attacks;
  const cost = attacks?.find((a) => a.id === slotId)?.cost;
  if (!raw || !cost) return false;
  if (!raw.correction) return !pin && !applied.length && sameCost(raw.codes, cost);
  const decision = applied[0]?.pin;
  return (
    !!pin &&
    !!pin.id &&
    !!pin.revision &&
    pin.source === source &&
    source.startsWith(printId + ":") &&
    pin.id === raw.correction.id &&
    /^[0-9a-f]{64}$/u.test(pin.rawSha256) &&
    raw.correction.rawSha256 === pin.rawSha256 &&
    applied.length === 1 &&
    applied[0]?.key === pin.id &&
    decision?.id === pin.id &&
    decision.revision === pin.revision &&
    decision.rawSha256 === pin.rawSha256 &&
    sameCost(raw.codes, pin.rawCost) &&
    sameCost(raw.codes, decision.rawCost) &&
    sameCost(cost, pin.cost) &&
    sameCost(cost, decision.cost)
  );
}

export function assessDeck(
  c: AdmissionCatalog,
  ctx: AdmissionContext,
  deck: DeckSubmission,
): DeckAssessment {
  const { rules, content, scope } = c;
  const checks: DeckAssessment["checks"] = {
    identity: "passed",
    construction: "blocked",
    format: "blocked",
    support: "blocked",
  };
  const issues: DeckAssessment["issues"] = [];
  const seen = new Set<number>();
  let total = 0;
  function result() {
    return { legal: Object.values(checks).every((x) => x === "passed"), total, checks, issues };
  }
  if (deck.catalogNamespace !== scope.catalogNamespace || !scope.catalogNamespace) {
    issues.push({ code: "NAMESPACE_MISMATCH" });
    checks.identity = "failed";
    return result();
  }
  if (!Array.isArray(deck.cards) || deck.cards.length > rules.deckSize || rules.deckSize !== 60) {
    issues.push({ code: "DECK_INVALID" });
    checks.identity = "failed";
    return result();
  }
  for (const [index, row] of deck.cards.entries()) {
    const line = index + 1;
    if (
      !row ||
      !Number.isSafeInteger(row.printId) ||
      row.printId <= 0 ||
      !Number.isSafeInteger(row.count) ||
      row.count <= 0 ||
      row.count > rules.deckSize
    ) {
      issues.push({ code: "DECK_INVALID", line });
      continue;
    }
    const { printId, count } = row;
    total += count;
    if (seen.has(printId)) issues.push({ code: "DUPLICATE_PRINT", line, printId });
    seen.add(printId);
    const print = content.prints[printId],
      review = c.prints[printId];
    if (!print || print.printId !== printId) {
      issues.push({ code: "UNKNOWN_PRINT", line, printId });
      continue;
    }
    const def = content.definitions[print.gameplayId];
    if (
      !review ||
      review.printId !== printId ||
      !def ||
      def.gameplayId !== print.gameplayId ||
      review.gameplayId !== print.gameplayId ||
      !review.revision ||
      review.definitionId !== def.definitionId
    )
      issues.push({ code: "SOURCE_INCOMPLETE", line, printId });
  }
  if (issues.length) {
    checks.identity = "failed";
    return result();
  }
  const allowed =
    scope.region === ctx.region &&
    scope.language === ctx.language &&
    scope.modes.includes(ctx.mode) &&
    rules.format === ctx.format &&
    instant(ctx.at) &&
    instant(scope.effectiveFrom) &&
    scope.effectiveFrom <= ctx.at &&
    (scope.effectiveUntil === null ||
      (instant(scope.effectiveUntil) && ctx.at < scope.effectiveUntil)) &&
    deck.cards.every(({ printId }) => content.prints[printId]!.formats?.includes(ctx.format));
  checks.format = allowed ? "passed" : "failed";
  if (!allowed) issues.push({ code: "FORMAT_NOT_ALLOWED" });
  const constructionRules = { ...rules };
  delete constructionRules.format;
  const totals = new Map<string, number>();
  for (const [i, { printId, count }] of deck.cards.entries()) {
    const groups = c.prints[printId]!.groups;
    if (!groups.length || new Set(groups).size !== groups.length)
      issues.push({ code: "GROUP_LIMIT", line: i + 1, printId });
    for (const group of groups) {
      const limit = c.limits[group],
        n = (totals.get(group) ?? 0) + count;
      if (
        !group ||
        !Object.hasOwn(c.limits, group) ||
        (limit !== null &&
          (limit === undefined || !Number.isSafeInteger(limit) || limit <= 0 || n > limit))
      ) {
        issues.push({ code: "GROUP_LIMIT", line: i + 1, printId, detail: group });
      }
      totals.set(group, n);
    }
  }
  for (const [i, { printId }] of deck.cards.entries()) {
    const review = c.prints[printId]!;
    if (!boundedDefinition(content.definitions[review.gameplayId]!)) {
      checks.support = "failed";
      issues.push({ code: "DEFINITION_UNSUPPORTED", line: i + 1, printId, detail: "effect_graph" });
    }
  }
  if (checks.support === "failed") return result();
  const valid =
    !issues.some((x) => x.code === "GROUP_LIMIT") &&
    total === rules.deckSize &&
    validateDeck(
      deck.cards.flatMap(({ printId, count }) => Array<number>(count).fill(printId)),
      content,
      constructionRules,
    );
  checks.construction = valid ? "passed" : "failed";
  if (!valid) issues.push({ code: "DECK_INVALID" });
  if (!valid || !allowed) return result();
  checks.support = scope.engineVersion === ENGINE_VERSION ? "passed" : "failed";
  if (checks.support === "failed") issues.push({ code: "ENGINE_INCOMPATIBLE" });
  const active = new Map<string, Decision[]>();
  for (const [key, decisions] of Object.entries(c.decisions)) {
    for (const pin of decisions) {
      const list = active.get(pin.source) ?? [];
      list.push({ key, pin });
      active.set(pin.source, list);
    }
  }
  for (const [i, { printId }] of deck.cards.entries()) {
    const r = c.prints[printId]!;
    const def = content.definitions[r.gameplayId]!;
    for (const slot of r.slots) {
      const { source } = slot;
      if (!costMatches(c, printId, def, slot, active.get(source) ?? [])) {
        issues.push({ code: "CORRECTION_STALE", line: i + 1, printId, detail: source });
        checks.support = "failed";
      }
    }
    for (const detail of unsupported(content.definitions[r.gameplayId]!, r)) {
      issues.push({ code: "DEFINITION_UNSUPPORTED", line: i + 1, printId, detail });
      checks.support = "failed";
    }
  }
  return result();
}
