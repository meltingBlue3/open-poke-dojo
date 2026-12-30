import { comparePrintId } from "../print-id.js";
import { normalizeHistoricalPackage } from "./legacy-prints.js";
import { summaryBehavior } from "../ability-summary.js";
import { cardAttribute } from "../card-attribute.js";
import { z } from "zod";
import {
  costFree,
  validCosts,
  validActivation,
  validateDeck,
  type CardDefinition,
  type AttackSlotDefinition,
  type CardDefinitionId,
  type MatchContentBundle,
  type MatchRuleset,
} from "@open-poke-dojo/engine";
import type { CardCatalogEntry, Format, FormatInfo } from "../catalog-types.js";
import { expandDeck } from "../decks.js";
import { canonicalBytes, readPackageJson, type Sha256 } from "./codec.js";
import { checkEffectWork } from "./definition.js";

import type { print } from "./fields.js";
import {
  source,
  publicFormat,
  indexBy,
  type PackageBody,
  type ResolvedProfile,
} from "./profile.js";

const document = source.extend({
  schemaVersion: z.literal(4),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
});
const rawEnvelope = z.object({
  schemaVersion: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  sha256: document.shape.sha256,
});

export function defaultFormatInfo(id: Format): FormatInfo {
  if (id === "standard") return { id, name: "标准赛制", shortName: "标准" };
  if (id === "expanded") return { id, name: "开放赛制", shortName: "开放" };
  return { id, name: id };
}

// Projection depends only on published print data, never on the two rosters.
export function cardFace(
  d: CardDefinition,
  p: z.infer<typeof print>,
  formats: CardCatalogEntry["formats"],
): CardCatalogEntry {
  const mon = d.category === "pokemon" ? d : d.asPokemon;
  const attribute = cardAttribute(d);
  return {
    printId: p.printId,
    gameplayId: d.gameplayId,
    name: d.name,
    category: d.category,
    formats,
    ruleTags: d.ruleTags ?? [],
    setCode: p.setCode ?? p.printId.slice(0, 2).toUpperCase(),
    ...(p.productAliases ? { productAliases: [...p.productAliases] } : {}),
    collectorNumber: p.collectorNumber ?? p.printId.slice(3),
    accentHex: p.accentHex ?? "#60728C",
    ...(attribute ? { attribute } : {}),
    ...(mon
      ? {
          stage: mon.stage ?? "basic",
          hp: mon.hp,
          retreat: mon.retreat,
          ...(mon.setup ? { setup: mon.setup } : {}),
        }
      : {}),
    ...(d.category !== "trainer" ? { basic: d.basic } : {}),
    ...(d.hpBonus ? { hpBonus: d.hpBonus } : {}),
    ...(d.category === "trainer"
      ? { subtype: d.subtype, trainerText: p.text ?? d.name, ...switchHint(d) }
      : {}),
    ...(d.category === "energy" && p.text ? { energyText: p.text } : {}),
    ...slotSummaries(d, mon, p),
  };
}
type PokemonBody = Extract<CardDefinition, { category: "pokemon" }> | CardDefinition["asPokemon"];
function slotSummaries(d: CardDefinition, mon: PokemonBody, p: z.infer<typeof print>) {
  return {
    attacksSummary: [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])].map(
      ({ id, name, cost, damage }) => ({ id, name, cost, damage, text: p.slotText?.[id] ?? "" }),
    ),
    abilitiesSummary: [...(mon?.abilities ?? []), ...(d.grant ? [d.grant] : [])].map((a) => ({
      id: a.id,
      name: a.name,
      text: p.slotText?.[a.id] ?? "",
      ...summaryBehavior(a),
    })),
  };
}

function switchHint(d: Extract<CardDefinition, { category: "trainer" }>) {
  const node = d.effect.find((n) => n.kind === "switch_active");
  return node ? { switchSide: node.side } : {};
}
export function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++) freeze(value[i]);
    } else {
      for (const key in value) if (Object.hasOwn(value, key)) freeze(value[key]);
    }
    Object.freeze(value);
  }
  return value;
}
function validateResponseEffects(d: CardDefinition) {
  if (!d.onActiveAttackDamage) return;
  checkEffectWork(d.onActiveAttackDamage);
  if (!d.onActiveAttackDamage.every(costFree))
    throw Error("INVALID_RULE: response requires cost-free effects " + d.definitionId);
}

function validateDefinition(d: CardDefinition) {
  const mon = d.category === "pokemon" ? d : d.asPokemon;
  const attacks = [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])];
  const abilities = [...(mon?.abilities ?? []), ...(d.grant ? [d.grant] : [])];
  const slots = [...attacks, ...abilities];
  for (const ability of abilities) {
    if (!validActivation(ability)) throw Error("INVALID_RULE: " + d.definitionId);
    if (ability.activation) checkEffectWork(ability.activation.effect);
  }
  for (const attack of attacks) checkEffectWork(attackEffects(attack));
  if (d.category === "trainer") checkEffectWork(d.effect, d.subtype === "item" && !d.pairPlayCount);
  validateResponseEffects(d);
  if (d.energyProfile?.onHandAttach) checkEffectWork(d.energyProfile.onHandAttach.effect);
  if (
    new Set(slots.map((slot) => slot.id)).size !== slots.length ||
    !validPokemonDefinition(mon) ||
    attacks.some((a) => !attackEffects(a).every(costFree)) ||
    !validCategoryDefinition(d)
  )
    throw Error("INVALID_RULE: " + d.definitionId);
}

function validCategoryDefinition(d: CardDefinition) {
  if (d.category === "trainer") return validCosts(d.effect);
  if (d.category === "energy") return Boolean(d.provides?.length || d.energyProfile);
  return true;
}

function attackEffects(attack: AttackSlotDefinition) {
  return [
    ...(attack.preDamageEffect ?? []),
    ...(attack.a5Effect ?? []),
    ...(attack.extraEnergyEffect?.effect ?? []),
  ];
}

function validPokemonDefinition(mon: PokemonBody) {
  if (!mon) return true;
  if (mon.basic !== ((mon.stage ?? "basic") === "basic")) return false;
  const selfSpecs = [
    ...(mon.staticModifiers ?? []),
    ...mon.abilities.flatMap((a) => a.staticModifiers ?? []),
  ];
  return !selfSpecs.some(
    (spec) =>
      (spec.kind === "reduce_colorless_cost" || spec.kind === "waive_attack_cost") &&
      spec.scope === "self" &&
      spec.attackId !== undefined &&
      !mon.attacks.some((move) => move.id === spec.attackId),
  );
}

export const packageRules: MatchRuleset = Object.freeze({
  version: "standard-stage3",
  deckSize: 60,
  benchSize: 5,
  prizeCount: 6,
  copyLimit: 4,
  granular: true,
  strictCombinationAdmission: true,
});
function compile(body: PackageBody) {
  const { version, presets } = body;
  const byPrint = indexBy(body.prints, (p) => p.printId, "PRINT");
  const byRevision = indexBy(
    body.revisions,
    (r): string => r.definition.definitionId,
    "DEFINITION",
  );
  const revisionCounts = new Map<string, number>();
  for (const { definition: d } of body.revisions) {
    validateDefinition(d);
    revisionCounts.set(d.gameplayId, (revisionCounts.get(d.gameplayId) ?? 0) + 1);
  }
  for (const r of body.revisions)
    if (revisionCounts.get(r.definition.gameplayId)! > 1 && !r.face)
      throw Error("MISSING_REVISION_FACE: " + r.definition.definitionId);

  const formats = [...indexBy(body.formats, (f) => f.id, "FORMAT").keys()];
  const profiles: Record<Format, ResolvedProfile> = Object.create(null);
  const formatMeta: Record<Format, FormatInfo> = Object.create(null);
  for (const f of body.formats) {
    formatMeta[f.id] = publicFormat(f);
    profiles[f.id] = compileProfile(f, version, byPrint, byRevision);
  }
  indexBy(presets, (p) => p.id, "PRESET");
  for (const p of presets) {
    const profile = profiles[p.format];
    if (!profile || !validateDeck(expandDeck(p.cards), profile.content, profile.rules))
      throw Error("INVALID_PRESET: " + p.id);
  }
  return freeze({ version, profiles, presets, format: formats[0]!, formats, formatMeta });
}

type FormatSource = PackageBody["formats"][number];
type PrintIndex = ReadonlyMap<string, PackageBody["prints"][number]>;
type RevisionIndex = ReadonlyMap<string, PackageBody["revisions"][number]>;

function compileProfile(
  f: FormatSource,
  version: string,
  byPrint: PrintIndex,
  byRevision: RevisionIndex,
): ResolvedProfile {
  const content = compileMembership(f, version, byPrint, byRevision);
  const rules: MatchRuleset = {
    ...packageRules,
    format: f.id,
    firstTurn: f.firstTurn ?? { attack: false, supporter: false },
    ...(f.toolsAreItems ? { toolsAreItems: true } : {}),
  };
  // Validate lightweight membership/binding indexes now, share immutable DSL
  // objects, and only project rich public faces if this profile is requested.
  let faces: Record<string, CardCatalogEntry> | undefined;
  const face = (id: string) => {
    if (faces) return faces[id];
    const member = content.prints[id];
    if (!member) return undefined;
    const p = byPrint.get(id)!;
    const d = content.definitions[member.gameplayId]!;
    const revisionFace = byRevision.get(d.definitionId)!.face;
    return freeze(
      cardFace(
        d,
        revisionFace ? { ...p, text: revisionFace.text, slotText: revisionFace.slotText } : p,
        [f.id],
      ),
    );
  };
  return Object.freeze({
    content: freeze(content),
    rules: freeze(rules),
    face,
    summary(id: string) {
      const member = content.prints[id];
      if (!member) return undefined;
      const p = byPrint.get(id)!;
      const d = content.definitions[member.gameplayId]!;
      const attribute = cardAttribute(d);
      return {
        printId: id,
        name: d.name,
        category: d.category,
        gameplayId: d.gameplayId,
        formats: [f.id],
        ...(d.category !== "trainer" ? { basic: d.basic } : {}),
        ...(p.productAliases ? { productAliases: p.productAliases } : {}),
        printed: { setCode: p.setCode ?? null, collectorNumber: p.collectorNumber ?? null },
        setCode: p.setCode ?? p.printId.slice(0, 2).toUpperCase(),
        collectorNumber: p.collectorNumber ?? id.slice(3),
        ...(attribute ? { attribute } : {}),
        accentHex: p.accentHex ?? "#60728C",
      };
    },
    get catalog() {
      if (faces) return faces;
      faces = Object.freeze(Object.fromEntries(f.playablePrintIds.map((id) => [id, face(id)!])));
      return faces;
    },
  });
}

function compileMembership(
  f: FormatSource,
  version: string,
  byPrint: PrintIndex,
  byRevision: RevisionIndex,
): MatchContentBundle {
  const content: MatchContentBundle = {
    version,
    prints: {},
    definitions: {},
    unresolvedCombinations: f.unresolvedCombinations as CardDefinitionId[][],
  };
  const bindings = indexBy(f.effectiveDefinitions, (b) => b.gameplayId, "BINDING");
  const selectedIds = new Set<string>();
  for (const { gameplayId, definitionId } of bindings.values()) {
    const r = byRevision.get(definitionId);
    if (!r) throw Error("UNKNOWN_DEFINITION: " + definitionId);
    if (r.definition.gameplayId !== gameplayId)
      throw Error("DEFINITION_OWNER_MISMATCH: " + definitionId);
    content.definitions[gameplayId] = r.definition;
    selectedIds.add(definitionId);
  }
  const used = new Set<string>();
  for (const id of f.playablePrintIds) {
    if (Object.hasOwn(content.prints, id)) throw Error("DUPLICATE_PLAYABLE_PRINT: " + id);
    const p = byPrint.get(id);
    if (!p) throw Error("UNKNOWN_PRINT: " + id);
    const binding = bindings.get(p.gameplayId);
    if (!binding) throw Error("MISSING_BINDING: " + p.gameplayId);
    const d = content.definitions[p.gameplayId]!;
    used.add(p.gameplayId);
    content.prints[id] = { printId: id, gameplayId: d.gameplayId, formats: [f.id] };
  }
  for (const id of bindings.keys()) if (!used.has(id)) throw Error("UNUSED_BINDING: " + id);
  for (const group of f.unresolvedCombinations)
    if (new Set(group).size !== group.length || group.some((id) => !selectedIds.has(id)))
      throw Error("INVALID_COMBINATION: " + f.id);
  return content;
}

export function buildPackage(input: unknown, sha: Sha256) {
  const data = source.parse(input);
  // Format and preset order is user-facing; registry ordering carries no meaning.
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  data.prints.sort((a, b) => comparePrintId(a.printId, b.printId));
  data.revisions.sort((a, b) => cmp(a.definition.definitionId, b.definition.definitionId));
  for (const f of data.formats) {
    f.playablePrintIds.sort(comparePrintId);
    f.effectiveDefinitions.sort((a, b) => cmp(a.gameplayId, b.gameplayId));
  }
  compile(data);
  const body = { schemaVersion: 4, ...data };
  return canonicalBytes({ ...body, sha256: sha(canonicalBytes(body)) });
}
export function readPackage(bytes: Uint8Array, sha: Sha256) {
  const { value, bodyBytes } = readPackageJson(bytes);
  const { schemaVersion, sha256 } = rawEnvelope.parse(value);
  if (sha(bodyBytes()) !== sha256) throw Error("PACKAGE_DIGEST_MISMATCH");
  // Keep all original fields for strict validation, including unknown keys.
  const body = document.parse(
    schemaVersion === 4 ? value : normalizeHistoricalPackage(value as Record<string, unknown>),
  );
  return Object.freeze({ ...compile(body), sha256 });
}
export type LoadedPackage = ReturnType<typeof readPackage>;
