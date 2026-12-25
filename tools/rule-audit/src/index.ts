import {
  attackSlots,
  discardBenchMatch,
  costFree,
  validCosts,
  unresolvedCombination,
  createMatch,
  findBehaviorResolutionErrors,
  type CardDefinition,
  type EffectNode,
  type MatchRuleset,
  type MatchContentBundle,
} from "@open-poke-dojo/engine";
import {
  cardAttribute,
  expandDeck,
  type PresetDeck,
  type CardCatalogEntry,
} from "@open-poke-dojo/cards";
import { validateDeckForFormat } from "@open-poke-dojo/rules";
type PokemonDefinition = Extract<CardDefinition, { category: "pokemon" }>;
const pokemonForm = (d: CardDefinition) => (d.category === "pokemon" ? d : d.asPokemon);
const validUnits = (units: number[]) =>
  units.length > 0 && units.every((n) => Number.isInteger(n) && n >= 1 && n <= 11);

function matchesSummaries(c: CardCatalogEntry, d: CardDefinition) {
  const mon = pokemonForm(d);
  const attacks = [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])];
  const abilities = [...(mon?.abilities ?? []), ...(d.grant ? [d.grant] : [])];
  return (
    c.attacksSummary?.length === attacks.length &&
    attacks.every((a, i) => {
      const s = c.attacksSummary[i];
      return (
        s?.id === a.id &&
        s.name === a.name &&
        s.damage === a.damage &&
        JSON.stringify(s.cost) === JSON.stringify(a.cost)
      );
    }) &&
    c.abilitiesSummary?.length === abilities.length &&
    abilities.every(
      (a, i) => c.abilitiesSummary[i]?.id === a.id && c.abilitiesSummary[i]?.name === a.name,
    )
  );
}

function matches(c: CardCatalogEntry, d: CardDefinition) {
  const mon = pokemonForm(d);
  return (
    c.attribute === cardAttribute(d) &&
    c.hp === mon?.hp &&
    c.retreat === mon?.retreat &&
    c.stage === (mon ? (mon.stage ?? "basic") : undefined) &&
    JSON.stringify(c.ruleTags) === JSON.stringify(d.ruleTags ?? []) &&
    matchesSummaries(c, d)
  );
}

type PokemonIndex = Map<string, PokemonDefinition[]>;
const named = (byName: PokemonIndex, name?: string) => byName.get(name ?? "") ?? [];

function cycle(byName: PokemonIndex, d: PokemonDefinition, path = new Set<string>()): boolean {
  if (path.has(d.name)) return true;
  return (
    !!d.evolvesFrom &&
    (byName.get(d.evolvesFrom) ?? []).some((base) =>
      cycle(byName, base, new Set([...path, d.name])),
    )
  );
}
function admitsDiscardPlacement(nodes: EffectNode[], target: CardDefinition): boolean {
  return nodes.some((node) => {
    if (node.kind === "bench_from_discard")
      return !!node.allowEvolution && node.side !== "opponent" && discardBenchMatch(target, node);
    if (node.kind === "conditional")
      return admitsDiscardPlacement([...node.then, ...(node.otherwise ?? [])], target);
    if (node.kind === "choose_one" || node.kind === "choose_order")
      return node.branches.some((branch) => admitsDiscardPlacement(branch, target));
    if (node.kind === "random_branch")
      return admitsDiscardPlacement([...node.heads, ...node.tails], target);
    return "nodes" in node && admitsDiscardPlacement(node.nodes, target);
  });
}
type FormatIndex = Map<string, Set<string>>;
function formatIndex(content: MatchContentBundle): FormatIndex {
  const formatsByGameplay: FormatIndex = new Map();
  for (const p of Object.values(content.prints)) {
    const formats = formatsByGameplay.get(p.gameplayId) ?? new Set<string>();
    for (const id of p.formats ?? []) formats.add(id);
    formatsByGameplay.set(p.gameplayId, formats);
  }
  return formatsByGameplay;
}
function hasPlacementSource(
  content: MatchContentBundle,
  formatsByGameplay: FormatIndex,
  target: CardDefinition,
) {
  const formats = formatsByGameplay.get(target.gameplayId);
  return (
    !!formats?.size &&
    [...formats].every((format) =>
      Object.values(content.definitions).some((source) => {
        if (
          source.gameplayId === target.gameplayId ||
          !formatsByGameplay.get(source.gameplayId)?.has(format)
        )
          return false;
        const nodes =
          source.category === "pokemon"
            ? [
                ...source.abilities.flatMap((a) => a.activation?.effect ?? []),
                ...source.attacks.flatMap((a) => [
                  ...(a.a5Effect ?? []),
                  ...(a.extraEnergyEffect?.effect ?? []),
                ]),
              ]
            : source.category === "trainer"
              ? source.effect
              : [];
        return admitsDiscardPlacement(nodes, target);
      }),
    )
  );
}

function permitsOffRosterEvolution(
  content: MatchContentBundle,
  byName: PokemonIndex,
  formats: FormatIndex,
  d: CardDefinition,
  mon: PokemonDefinition,
) {
  const stage = mon.stage ?? "basic";
  return (
    !!mon.offRosterEvolution &&
    (stage === "stage1" || stage === "stage2") &&
    !!mon.evolvesFrom?.trim() &&
    !mon.skipFrom &&
    !byName.has(mon.evolvesFrom) &&
    hasPlacementSource(content, formats, d)
  );
}

function invalidEvolution(
  content: MatchContentBundle,
  byName: PokemonIndex,
  formats: FormatIndex,
  d: CardDefinition,
  mon: PokemonDefinition,
) {
  const stage = mon.stage ?? "basic";
  const required =
    stage === "stage2"
      ? "stage1"
      : stage === "stage1" || stage === "vstar" || stage === "vmax"
        ? "basic"
        : undefined;
  const bases = named(byName, mon.evolvesFrom).filter(
    (b) =>
      b.name === mon.evolvesFrom &&
      (b.stage ?? "basic") === required &&
      (required !== "basic" || b.basic) &&
      (!(stage === "vstar" || stage === "vmax") || b.ruleTags?.includes("V")),
  );
  const offRoster = permitsOffRosterEvolution(content, byName, formats, d, mon);
  return (
    (mon.offRosterEvolution && !offRoster) ||
    (required && (!mon.evolvesFrom?.trim() || (!bases.length && !offRoster))) ||
    (!required && mon.evolvesFrom !== undefined) ||
    cycle(byName, mon) ||
    (mon.skipFrom !== undefined &&
      (stage !== "stage2" ||
        !mon.skipFrom.trim() ||
        !bases.some((b) => b.evolvesFrom === mon.skipFrom)))
  );
}

function invalidIdentity(formats: FormatIndex, key: string, d: CardDefinition, seen: Set<string>) {
  return (
    !key ||
    key !== d.gameplayId ||
    !d.definitionId ||
    seen.has(d.definitionId) ||
    !d.name ||
    !formats.has(key)
  );
}
function invalidEnergy(d: CardDefinition) {
  return (
    d.category === "energy" &&
    ((!d.provides && !d.energyProfile) ||
      (d.provides && !validUnits(d.provides)) ||
      (d.energyProfile &&
        (!d.energyProfile.units.length || !d.energyProfile.units.every(validUnits))))
  );
}
function auditSlotsAndCosts(
  d: CardDefinition,
  key: string,
  mon: PokemonDefinition | undefined,
  errors: string[],
) {
  const granted = [...(d.grantedAttacks ?? []).map((a) => a.id), ...(d.grant ? [d.grant.id] : [])];
  const slots = [...(mon?.attacks ?? []), ...(mon?.abilities ?? [])]
    .map((s) => s.id)
    .concat(granted);
  if (new Set(slots).size !== slots.length || slots.some((id) => !id.trim()))
    errors.push("slots " + key);
  const attacks = [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])];
  if (attacks.some((a) => a.cost.length && !validUnits(a.cost))) errors.push("energy cost " + key);
  if (granted.some((x) => !x) || new Set(granted).size !== granted.length)
    errors.push("grant " + key);
  if (
    (d.category === "trainer" && !validCosts(d.effect)) ||
    attacks.some((a) =>
      [...(a.a5Effect ?? []), ...(a.extraEnergyEffect?.effect ?? [])].some((n) => !costFree(n)),
    )
  )
    errors.push("cost " + key);
}

function auditDefinitions(content: MatchContentBundle, errors: string[]) {
  const mons = Object.values(content.definitions).filter((d) => d.category === "pokemon");
  const byName = Map.groupBy(mons, (m) => m.name);
  const formats = formatIndex(content);
  const seen = new Set<string>();
  for (const [key, d] of Object.entries(content.definitions)) {
    if (invalidIdentity(formats, key, d, seen)) errors.push("identity " + key);
    seen.add(d.definitionId);
    const mon = pokemonForm(d);
    if (mon) {
      if (!attackSlots(mon)) errors.push("slots " + key);
      if (invalidEvolution(content, byName, formats, d, mon)) errors.push("evolution " + key);
    }
    if (invalidEnergy(d)) errors.push("energy " + key);
    auditSlotsAndCosts(d, key, mon, errors);
  }
}

function auditCatalog(
  content: MatchContentBundle,
  catalog: Record<number, CardCatalogEntry>,
  errors: string[],
) {
  for (const [key, p] of Object.entries(content.prints)) {
    const c = catalog[p.printId],
      d = content.definitions[p.gameplayId];
    if (
      Number(key) !== p.printId ||
      !d ||
      !c ||
      c.printId !== p.printId ||
      c.gameplayId !== p.gameplayId ||
      c.category !== d.category ||
      c.name !== d.name ||
      !c.setCode ||
      !c.collectorNumber ||
      !/^#[0-9a-f]{6}$/i.test(c.accentHex) ||
      !c.formats?.length ||
      JSON.stringify(c.formats) !== JSON.stringify(p.formats) ||
      !matches(c, d) ||
      (d.category === "trainer" && (!c.trainerText || c.subtype !== d.subtype))
    )
      errors.push("catalog " + key);
  }
}
function auditPairs(
  content: MatchContentBundle,
  decks: PresetDeck[],
  rules: MatchRuleset,
  errors: string[],
) {
  const blockedPairs: string[] = [];
  const valid = decks.filter((d) => {
    if (validateDeckForFormat(d.cards, content, rules, d.format).legal) return true;
    errors.push("deck " + d.id);
    return false;
  });
  for (const [i, a] of valid.entries())
    for (const b of valid.slice(i)) {
      const pairFormat =
        a.format === b.format
          ? a.format
          : [a.format, b.format, "expanded"].find(
              (f) =>
                validateDeckForFormat(a.cards, content, rules, f).legal &&
                validateDeckForFormat(b.cards, content, rules, f).legal,
            );
      if (!pairFormat) continue;
      const matchId = a.id + "/" + b.id;
      // A declared pending ruling blocks just that pairing at admission.
      if (unresolvedCombination(content, [...expandDeck(a.cards), ...expandDeck(b.cards)])) {
        blockedPairs.push(matchId);
        continue;
      }
      const result = createMatch({
        matchId,
        content,
        rules: {
          ...rules,
          format: pairFormat,
          strictCombinationAdmission: true,
        },
        decks: { A: expandDeck(a.cards), B: expandDeck(b.cards) },
        random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
      });
      if (result.status !== "candidate") errors.push("combination " + matchId);
    }
  return blockedPairs;
}

export function auditContentBundle(
  content: MatchContentBundle,
  catalog: Record<number, CardCatalogEntry>,
  decks: PresetDeck[],
  rules: MatchRuleset,
) {
  const errors = findBehaviorResolutionErrors(content);
  auditDefinitions(content, errors);
  auditCatalog(content, catalog, errors);
  const blockedPairs = auditPairs(content, decks, rules, errors);
  return { ok: !errors.length, errors, blockedPairs };
}
