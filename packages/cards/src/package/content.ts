import { cardAttribute } from "../card-attribute.js";
import { z } from "zod";
import {
  costFree,
  validCosts,
  validActivation,
  validateDeck,
  type CardDefinition,
  type CardDefinitionId,
  type MatchContentBundle,
  type MatchRuleset,
} from "@open-poke-dojo/engine";
import type { CardCatalogEntry, Format, FormatInfo } from "../catalog-types.js";
import { expandDeck } from "../decks.js";
import { canonicalBytes, readContentJson, type Sha256 } from "./codec.js";
import { checkEffectWork, definition, identifier } from "./definition.js";

const color = z.string().regex(/^#[a-fA-F0-9]{6}$/u);
const printId = z.number().int().positive().safe();
const formatId = z.string().regex(/^(?:standard|expanded|era-[a-z0-9][a-z0-9._-]{0,59})$/u);
const formatInfo = z.strictObject({
  id: formatId,
  name: z.string().trim().min(1).max(64),
  shortName: z.string().trim().min(1).max(24).optional(),
  eraId: z.string().trim().min(1).max(128).optional(),
  startsOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/u)
    .optional(),
  toolsAreItems: z.literal(true).optional(),
  legalMarks: z.array(z.string().trim().min(1).max(16)).min(1).max(20).optional(),
});
const print = z.strictObject({
  printId,
  setCode: z.string().min(1).optional(),
  productAliases: z.array(identifier).min(1).max(16).optional(),
  collectorNumber: z.string().min(1).optional(),
  accentHex: color.optional(),
  text: z.string().optional(),
  slotText: z.record(identifier, z.string()).optional(),
  formats: formatId.array().min(1).optional(),
});
const preset = z.strictObject({
  id: identifier,
  name: z.string().min(1).max(64),
  accentHex: color,
  format: formatId,
  cards: z
    .array(z.strictObject({ printId, count: printId.max(60) }))
    .min(1)
    .max(60),
});
const source = z.strictObject({
  version: identifier.refine((v) => v !== "verification"),
  format: formatId.optional(),
  formats: formatInfo.array().min(1).optional(),
  cards: z
    .array(
      z.strictObject({
        prints: print.array().min(1),
        definition,
        formats: formatId.array().min(1).optional(),
      }),
    )
    .min(1),
  presets: preset.array(),
  unresolvedCombinations: z.array(identifier.array().min(1)),
});
const document = source.extend({
  schemaVersion: z.literal(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
});
type Body = z.infer<typeof source>;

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
    setCode: p.setCode ?? "CN",
    ...(p.productAliases ? { productAliases: [...p.productAliases] } : {}),
    collectorNumber: p.collectorNumber ?? String(p.printId),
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
    attacksSummary: [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])].map(
      ({ id, name, cost, damage }) => ({ id, name, cost, damage, text: p.slotText?.[id] ?? "" }),
    ),
    abilitiesSummary: [...(mon?.abilities ?? []), ...(d.grant ? [d.grant] : [])].map(
      ({ id, name }) => ({ id, name, text: p.slotText?.[id] ?? "" }),
    ),
  };
}
function switchHint(d: Extract<CardDefinition, { category: "trainer" }>) {
  const node = d.effect.find((n) => n.kind === "switch_active");
  return node ? { switchSide: node.side } : {};
}
export function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const v of Object.values(value)) freeze(v);
    Object.freeze(value);
  }
  return value;
}
function compile(body: Body) {
  const { version, presets, unresolvedCombinations } = body;
  if (!body.format && !body.formats?.length) throw Error("MISSING_FORMAT");
  const formatMeta: Record<Format, FormatInfo> = {};
  const formats: Format[] = [];
  if (body.formats?.length) {
    for (const entry of body.formats) {
      if (Object.hasOwn(formatMeta, entry.id)) throw Error("DUPLICATE_FORMAT: " + entry.id);
      formatMeta[entry.id] = {
        id: entry.id,
        name: entry.name,
        ...(entry.shortName !== undefined ? { shortName: entry.shortName } : {}),
        ...(entry.eraId !== undefined ? { eraId: entry.eraId } : {}),
        ...(entry.startsOn !== undefined ? { startsOn: entry.startsOn } : {}),
        ...(entry.toolsAreItems ? { toolsAreItems: true } : {}),
        ...(entry.legalMarks !== undefined ? { legalMarks: [...entry.legalMarks] } : {}),
      };
      formats.push(entry.id);
    }
    if (body.format && !Object.hasOwn(formatMeta, body.format))
      throw Error("UNKNOWN_FORMAT: " + body.format);
  } else {
    const id = body.format!;
    formatMeta[id] = defaultFormatInfo(id);
    formats.push(id);
  }
  const declaredFormats = new Set(formats);
  const primaryFormat = body.format ?? formats[0]!;
  const resolveFormats = (declared: Format[] | undefined, fallback: Format[], context: string) => {
    const list = declared ?? fallback;
    if (new Set(list).size !== list.length || list.some((id) => !declaredFormats.has(id)))
      throw Error("INVALID_FORMAT: " + context);
    return list;
  };
  const content: MatchContentBundle = {
    version,
    prints: {},
    definitions: {},
    ...(body.formats?.some((f) => f.toolsAreItems)
      ? { toolsAreItemsFormats: body.formats.filter((f) => f.toolsAreItems).map((f) => f.id) }
      : {}),
    unresolvedCombinations: unresolvedCombinations as CardDefinitionId[][],
  };
  const catalog: Record<number, CardCatalogEntry> = {};
  const known = new Set<string>();
  for (const { prints, definition: d, formats: cardDeclaredFormats } of body.cards) {
    if (known.has(d.definitionId) || Object.hasOwn(content.definitions, d.gameplayId))
      throw Error("DUPLICATE_DEFINITION: " + d.definitionId);
    known.add(d.definitionId);
    const cardFormats = resolveFormats(cardDeclaredFormats, formats, d.definitionId);
    const mon = d.category === "pokemon" ? d : d.asPokemon;
    const attacks = [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])];
    const abilities = [...(mon?.abilities ?? []), ...(d.grant ? [d.grant] : [])];
    const slots = [...attacks, ...abilities];
    for (const ability of abilities) {
      if (!validActivation(ability)) throw Error("INVALID_RULE: " + d.definitionId);
      if (ability.activation) checkEffectWork(ability.activation.effect);
    }
    for (const attack of attacks) if (attack.a5Effect) checkEffectWork(attack.a5Effect);
    if (d.category === "trainer")
      checkEffectWork(d.effect, d.subtype === "item" && !d.pairPlayCount);
    if (
      new Set(slots.map((slot) => slot.id)).size !== slots.length ||
      (mon && mon.basic !== ((mon.stage ?? "basic") === "basic")) ||
      mon?.abilities.some(
        (a) =>
          a.reduceColorlessByOpponentPrizes &&
          !mon.attacks.some((move) => move.id === a.reduceColorlessByOpponentPrizes),
      ) ||
      attacks.some((a) => a.a5Effect?.some((n) => !costFree(n))) ||
      (d.category === "trainer" && !validCosts(d.effect)) ||
      (d.category === "energy" && !d.provides?.length && !d.energyProfile)
    )
      throw Error("INVALID_RULE: " + d.definitionId);
    content.definitions[d.gameplayId] = d;
    for (const p of prints) {
      if (content.prints[p.printId]) throw Error("DUPLICATE_PRINT: " + p.printId);
      const printFormats = resolveFormats(p.formats, cardFormats, String(p.printId));
      content.prints[p.printId] = {
        printId: p.printId,
        gameplayId: d.gameplayId,
        formats: [...printFormats],
      };
      catalog[p.printId] = cardFace(d, p, [...printFormats]);
    }
  }
  for (const group of unresolvedCombinations) {
    if (group.some((id) => !known.has(id)) || new Set(group).size !== group.length)
      throw Error("INVALID_COMBINATION");
  }
  const ids = new Set<string>();
  for (const p of presets) {
    if (
      ids.has(p.id) ||
      !declaredFormats.has(p.format) ||
      !validateDeck(expandDeck(p.cards), content, { ...packageRules, format: p.format })
    )
      throw Error("INVALID_PRESET: " + p.id);
    ids.add(p.id);
  }
  return freeze({ content, catalog, presets, format: primaryFormat, formats, formatMeta });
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
export function buildPackage(input: unknown, sha: Sha256) {
  const data = source.parse(input);
  for (const card of data.cards) card.prints.sort((a, b) => a.printId - b.printId);
  data.cards.sort((a, b) => a.prints[0]!.printId - b.prints[0]!.printId);
  compile(data);
  const body = { schemaVersion: 1, ...data };
  return canonicalBytes({ ...body, sha256: sha(canonicalBytes(body)) });
}
export function readPackage(bytes: Uint8Array, sha: Sha256) {
  const { sha256, ...body } = document.parse(readContentJson(bytes));
  if (sha(canonicalBytes(body)) !== sha256) throw Error("PACKAGE_DIGEST_MISMATCH");
  return Object.freeze({ ...compile(body), sha256 });
}
export type LoadedPackage = ReturnType<typeof readPackage>;
