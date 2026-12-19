import type {
  MatchContentBundle,
  MatchRuleset,
  SeatId,
  GameplayCardId,
  CardDefinitionId,
  CurrentRole,
} from "@open-poke-dojo/engine";

export interface DeckSubmission {
  catalogNamespace: string;
  cards: readonly { printId: number; count: number }[];
}
export interface AdmissionContext {
  region: string;
  language: string;
  mode: string;
  format: "standard" | "expanded";
  at: string;
}
export interface CorrectionPin {
  id: string;
  source: string;
  revision: string;
  rawSha256: string;
  rawCost: number[];
  cost: number[];
}
export interface SlotReview {
  correction?: CorrectionPin;
  source: string;
  slotId: string;
  revision: string;
  kind:
    | "energy"
    | "attack"
    | "ability"
    | "trainer"
    | "form_attack"
    | "form_ability"
    | "power_attack"
    | "power_ability"
    | "grant_attack"
    | "grant_ability"
    | "attachment";
  quota?: "player:vstar" | "player:gx" | "entity" | `group:${string}`;
  traits: string[];
  status: "verified" | "blocked" | "disabled";
}
export interface PrintReview {
  printId: number;
  gameplayId: GameplayCardId;
  definitionId: CardDefinitionId;
  revision: string;
  required: string[];
  /** Exact source costs, independently of the current decision register. */
  attackSources: Record<
    string,
    { codes: number[]; correction?: { id: string; rawSha256: string } }
  >;
  slots: SlotReview[];
  groups: string[];
}
/** Host-supplied, verified facts for one revision. Never supplied by players. */
export interface AdmissionCatalog {
  scope: {
    catalogNamespace: string;
    region: string;
    language: string;
    modes: string[];
    effectiveFrom: string;
    effectiveUntil: string | null;
    engineVersion: string;
  };
  content: MatchContentBundle;
  rules: MatchRuleset;
  prints: Record<number, PrintReview>;
  limits: Record<string, number | null>;
  decisions: Record<string, CorrectionPin[]>;
  permissions: AcquisitionPermission[];
  exclusions: CombinationExclusion[];
}
type Outcome = "passed" | "failed" | "blocked";
export interface DeckAssessment {
  legal: boolean;
  total: number;
  checks: Record<"identity" | "construction" | "format" | "support", Outcome>;
  issues: { code: string; line?: number; printId?: number; detail?: string }[];
}

export type Route =
  | "native"
  | "grant"
  | "evolution"
  | "form"
  | "attachment"
  | "own_hand"
  | "rival_hand"
  | "rival_discard"
  | "rewrite"
  | "borrow_rewritten";
export interface AcquisitionPermission {
  id: string;
  from: string;
  to: string;
  /** Exact call location in the pinned caller revision for each loan. */
  node?: string;
  fromDefinitionRevision: string;
  toDefinitionRevision: string;
  fromRevision: string;
  toRevision: string;
  via: Exclude<Route, "native" | "form" | "attachment">;
  /** For a borrowed, rewritten supporter, both suppliers must be bound. */
  rewriter?: string;
  rewriterRevision?: string;
  rewriterDefinitionRevision?: string;
  status: "verified" | "unproven" | "restricted";
}
export interface RosterCopy {
  id: string;
  line: number;
  copy: number;
  owner: SeatId;
  printId: number;
}
export interface SupplyPath {
  source: string;
  slotId: string;
  slotRevision: string;
  definitionId: CardDefinitionId;
  definitionRevision: string;
  owner: SeatId;
  actor: SeatId;
  entity: string;
  host: string;
  printId: number;
  via: Route;
  role: CurrentRole;
  zone: "attachment" | "hand" | "discard" | "in_play";
  window: "A5" | "M" | "continuous";
  private: boolean;
  quota?: string;
  quotaKey?: string;
  caller?: string;
  node?: string;
  permission?: string;
  parents: number[];
}
export interface CombinationTerm {
  source: string;
  via?: Route;
  role?: CurrentRole;
  caller?: string;
  actor?: "self" | "other";
  owner?: "self" | "other";
  window?: SupplyPath["window"];
  zone?: SupplyPath["zone"];
  minimum?: number;
  /** Terms with the same label must have a common host. */
  sameHost?: string;
}
export interface CombinationExclusion {
  id: string;
  all: CombinationTerm[];
  verdict: "restricted" | "unproven";
}
export interface MatchMaterial {
  content: MatchContentBundle;
  rules: MatchRuleset;
  rosters: Record<SeatId, number[]>;
}
export interface PairIssue {
  id: string;
  reason: string;
  paths: number[];
}
/** Private verification data. Only publicPairDecision may cross the player boundary. */
export type PairAssessment = {
  decks: Record<SeatId, DeckAssessment>;
  copies: RosterCopy[];
  paths: SupplyPath[];
  issues: PairIssue[];
} & (
  | { eligible: true; code: "ELIGIBLE"; bundle: MatchMaterial }
  | { eligible: false; code: "DECK_INVALID" | "PAIR_RESTRICTED" | "PAIR_UNPROVEN" }
);
