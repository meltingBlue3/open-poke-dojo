import type { CardPrintId } from "@open-poke-dojo/engine";

export type MissingnessKind =
  | "present"
  | "missing_key"
  | "explicit_null"
  | "empty_or_whitespace"
  | "empty_array"
  | "sentinel"
  | "explicit_zero"
  | "not_applicable"
  | "unparseable";

export interface CodepointSpan {
  /** Zero-based inclusive Unicode codepoint offset in decoded raw string. */
  readonly start: number;
  /** Zero-based exclusive Unicode codepoint offset in decoded raw string. */
  readonly end: number;
}

export interface TextSegment {
  readonly span: CodepointSpan;
  readonly role:
    | "proprietary_body"
    | "legacy_tool_attach_boilerplate"
    | "new_tool_boilerplate"
    | "legacy_item_boilerplate"
    | "item_boilerplate"
    | "supporter_boilerplate"
    | "stadium_boilerplate"
    | "prism_star_rule"
    | "separator"
    | "unclassified_residue";
  readonly rawText: string;
  readonly matchedRuleId?: string;
}

export interface FourViewText {
  readonly raw: string;
  readonly codepointLength: number;
  readonly hasZeroWidthFormat: boolean;
  readonly hasLiteralBackslashN: boolean;
  readonly hasRealNewline: boolean;
  readonly looseComparison: string;
  readonly strictComparison: string;
  readonly segments: readonly TextSegment[];
}

export interface RawCardRow {
  readonly id: number;
  readonly name: string | null;
  readonly yoren_code: string | null;
  readonly card_type: string | null;
  readonly commodity_code: string | null;
  readonly image_url: string | null;
  readonly cdn_image_url: string | null;
  readonly list_json: string;
  readonly detail_json: string | null;
  readonly updated_at: string | null;
  readonly local_image_path: string | null;
  /** Optional delivery metadata for idempotent deduplication / slice checks. */
  readonly deliveryCredential?: string;
  readonly sliceId?: string;
}

/** Independent expected membership and input bytes, supplied by the data owner. */
export interface SourceAttestation {
  readonly sourceRevision: string;
  readonly reviewedBy: string;
  readonly printCount: number;
  readonly printIdsSha256: string;
  readonly sevenColumnSha256: string;
  readonly approvedMatrixDiffSha256?: string;
}

export interface SourceScopeDeclaration {
  readonly attestation?: SourceAttestation;
  readonly sourceSystem: string;
  readonly dataset: string;
  readonly region: string;
  readonly language: string;
  readonly scopeKind: "full_snapshot" | "delta_changeset" | "subset_draft";
  readonly expectedSliceIds?: readonly string[];
  readonly receivedSliceIds?: readonly string[];
  readonly expectedCommodities?: readonly string[];
  readonly completeCredential: boolean;
  readonly parentSnapshotId?: string | null;
  readonly withdrawnPrintIds?: readonly number[];
  readonly effectiveAt: string;
}

export interface SnapshotDigests {
  readonly printIdsSha256: string;
  readonly projection09Sha256: string;
  readonly sevenColumnSha256: string;
}

export interface FrozenRawRecord {
  readonly printId: CardPrintId;
  readonly row: RawCardRow;
  readonly parsedList: Record<string, unknown> | null;
  readonly parsedDetail: Record<string, unknown> | null;
  readonly listParseError: string | null;
  readonly detailParseError: string | null;
  readonly crossLocationIssues: readonly string[];
  readonly unknownKeys: readonly string[];
}

export interface FrozenSourceSnapshot {
  readonly sourceSnapshotId: string;
  readonly scope: SourceScopeDeclaration;
  readonly records: readonly FrozenRawRecord[];
  readonly recordById: ReadonlyMap<CardPrintId, FrozenRawRecord>;
  readonly digests: SnapshotDigests;
  readonly batchBlockingErrors: readonly string[];
  readonly deduplicatedDeliveries: readonly number[];
}
