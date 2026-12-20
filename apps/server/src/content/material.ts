import { createHash } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { canonicalBytes, digestContent, type ExecutionManifest } from "@open-poke-dojo/cards";
import type { CardDefinitionId, GameplayCardId, MatchConfig } from "@open-poke-dojo/engine";
import { assessPair, type AdmissionCatalog, type SlotReview } from "@open-poke-dojo/rules";
import type {
  StartRecord,
  OpeningBinding,
  FrozenStart,
  InitialMaterial,
} from "@open-poke-dojo/database";

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const digest = (data: unknown) => sha(canonicalBytes(data));

// The isolated review has three native slots. These are the reviewed raw
// sources, including the cost before any corrections, not client assertions.
const slots: Record<
  number,
  { source: string; kind: SlotReview["kind"]; traits: string[]; cost?: number[] }
> = {
  1: { source: "1:B:1", kind: "energy", traits: [] },
  209: { source: "209:D:1", kind: "attack", traits: ["damage"], cost: [11] },
  881: {
    source: "881:T:1",
    kind: "trainer",
    traits: ["item", "pay_discard_cost", "search_deck", "shuffle_deck", "dispose_in_use"],
  },
};
export function admissionCatalog(e: ExecutionManifest, version: string): AdmissionCatalog {
  const content: AdmissionCatalog["content"] = { version, prints: {}, definitions: {} };
  const prints: AdmissionCatalog["prints"] = {};
  if (e.prints.length !== Object.keys(slots).length || e.definitions.length !== e.prints.length)
    throw Error("CONTENT_INCOMPATIBLE");
  for (const p of e.prints) {
    const { printId } = p;
    const slot = slots[printId];
    const d = e.definitions.find((x) => x.definitionId === p.definitionId);
    if (
      !d ||
      !slot ||
      prints[printId] ||
      d.gameplayId !== p.gameplayId ||
      d.definitionRevision !== p.definitionRevision ||
      d.definitionRevision !== "1" ||
      d.slotRevision !== "1" ||
      d.rule.category !== p.category
    )
      throw Error("CONTENT_INCOMPATIBLE");
    const gameplayId = p.gameplayId as GameplayCardId,
      definitionId = p.definitionId as CardDefinitionId;
    content.prints[printId] = { printId, gameplayId, formats: [e.scope.format] };
    content.definitions[gameplayId] = { ...d.rule, gameplayId, definitionId, name: p.name };
    const { source, kind, traits, cost } = slot;
    prints[printId] = {
      printId,
      gameplayId,
      definitionId,
      revision: d.definitionRevision,
      required: [source],
      groups: [p.restrictionGroupId],
      attackSources: cost ? { [source]: { codes: cost } } : {},
      slots: [
        { source, kind, traits, slotId: d.slotId, revision: d.slotRevision, status: "verified" },
      ],
    };
  }
  return {
    content,
    prints,
    scope: {
      ...e.scope,
      engineVersion: e.compatibility.engineVersion,
      catalogNamespace: e.catalogNamespace,
    },
    rules: { ...e.rules, strictCombinationAdmission: true },
    limits: Object.fromEntries(e.restrictions.map((x) => [x.restrictionGroupId, x.limit])),
    permissions: [],
    decisions: {},
    exclusions: [],
  };
}

export function assemble(execution: ExecutionManifest, frozen: FrozenStart, at: string) {
  const { pin, decks } = frozen;
  const pair = assessPair(admissionCatalog(execution, pin.candidateDigest), { ...pin, at }, decks);
  if (!pair.eligible) return;
  const { content, rules, rosters } = pair.bundle;
  const positions = execution.definitions
    .filter((d) => Object.hasOwn(content.definitions, d.gameplayId))
    .map(({ definitionId, definitionRevision, slotId, slotRevision, callSiteId, positions }) => ({
      definitionId,
      definitionRevision,
      slotId,
      slotRevision,
      callSiteId,
      positions,
    }));
  const offsets = { A: 0, B: 0 };
  const copies = pair.copies.map((copy) => ({
    ...copy,
    instanceId: copy.owner + ":" + offsets[copy.owner]++,
  }));
  return {
    config(initial: InitialMaterial): MatchConfig {
      return {
        matchId: initial.matchId,
        content,
        rules,
        decks: rosters,
        random: { version: "xoshiro128ss-v1", seed: initial.seed },
      };
    },
    binding(request: StartRecord, admittedAt: string): OpeningBinding {
      const { creationKey, intentDigest, initial } = request;
      if (
        !initial ||
        !equal(frozen, request.frozen) ||
        digest(request.intent) !== intentDigest ||
        admittedAt < frozen.checkedAt
      )
        throw Error("BINDING_MISMATCH");
      const { matchId } = initial;
      const { candidateDigest, decisionDigest, epoch, activationId } = pin;
      const material = {
        schemaVersion: "binding.v1",
        creationKey,
        intentDigest,
        matchId,
        pin,
        admittedAt,
        checkedAt: frozen.checkedAt,
        timerSeconds: frozen.timerSeconds,
        decksDigest: digest(decks),
        initialDigest: digest(initial),
        copies,
        positions,
        compatibility: execution.compatibility,
        scope: execution.scope,
        rules,
        bundleDigest: digestContent("bundle", { content, rules, positions }, sha),
      };
      return {
        creationKey,
        matchId,
        activationId,
        epoch,
        decisionDigest,
        candidateDigest,
        admittedAt: new Date(admittedAt),
        material,
        bindingDigest: digestContent("binding", material, sha),
      };
    },
  };
}
