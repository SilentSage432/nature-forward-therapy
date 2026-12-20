import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";
import type { UnsupportedCanonicalValue } from "@/lib/homepage-studio/canonical-compat";

export const HOMEPAGE_STUDIO_STATE_KEY = "default" as const;

export type StudioActor = {
  id: string;
  email: string;
};

export type StudioDesignSource =
  | "site-design-draft"
  | "site-design-published"
  | "canonical-default";

export type HomepageStudioWorkspace = {
  document: HomepageStudioDocument;
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  draftUpdatedAt: string | null;
  draftUpdatedByEmail: string | null;
  publishedAt: string | null;
  publishedByEmail: string | null;
  lastPublishedDocument: HomepageStudioDocument | null;
  draftValid: true;
  /**
   * How design was chosen for the current persisted draft at last
   * initialization or reset. Save Draft does not change this metadata field
   * in storage; status may recompute live drift separately.
   */
  designSourceAtBaseline: StudioDesignSource | null;
};

export type HomepageStudioWorkspaceInvalid = {
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  draftUpdatedAt: string | null;
  draftUpdatedByEmail: string | null;
  draftValid: false;
  issues?: string[];
  /** Raw draftJson preserved — never auto-reset. */
  rawDraftJson: unknown;
};

export type HomepageStudioStatus = {
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  liveCanonicalEpoch: number | null;
  liveContentFingerprint: string | null;
  contentFingerprintDrift: boolean;
  canonicalEpochDrift: boolean;
  draftUpdatedAt: string | null;
  draftUpdatedByEmail: string | null;
  draftValid: boolean;
  /**
   * True when live CMS content fingerprint differs from baseline.
   * Detectable even when HOMEPAGE_CANONICAL_EPOCH_WRITES is inactive.
   */
  hasCanonicalContentDrift: boolean;
  /**
   * H5.4: non-null when live CMS content cannot be represented by Studio
   * (explains why `liveContentFingerprint` is null). Never implies data loss.
   */
  liveContentIncompatibility?: string | null;
};

export type StudioOperationOk<T> = {
  ok: true;
  data: T;
  message?: string;
};

export type StudioOperationUnauthorized = {
  ok: false;
  code: "UNAUTHORIZED";
  message: string;
};

export type StudioOperationConflict = {
  ok: false;
  code: "CONFLICT";
  message: string;
  expectedDraftRevision?: number;
  actualDraftRevision?: number;
};

export type StudioOperationInvalid = {
  ok: false;
  code: "INVALID_DOCUMENT" | "INVALID_DRAFT";
  message: string;
  issues?: string[];
  /** Present for INVALID_DRAFT — raw storage preserved. */
  data?: HomepageStudioWorkspaceInvalid;
};

export type StudioOperationNotFound = {
  ok: false;
  code: "NOT_FOUND";
  message: string;
};

export type StudioOperationUnavailable = {
  ok: false;
  code: "TABLES_MISSING" | "EPOCH_UNAVAILABLE" | "CMS_UNAVAILABLE";
  message: string;
};

/**
 * H5.4 (F2): live CMS content contains values Studio cannot represent
 * (for example an insurance name outside the curated list). Fail-closed:
 * no draft/audit rows were created and no canonical data was touched.
 */
export type StudioOperationUnsupportedContent = {
  ok: false;
  code: "UNSUPPORTED_CANONICAL_CONTENT";
  message: string;
  /** Exact unsupported stored values, grouped by field (may be empty when `issues` explain). */
  unsupported: UnsupportedCanonicalValue[];
  issues?: string[];
};

export type StudioOperationError = {
  ok: false;
  code: "ERROR";
  message: string;
};

/**
 * The stored draft is Homepage Studio document version 2.
 * Version 1 load, save, and reset must refuse it instead of rewriting it.
 */
export type StudioOperationDraftUpgraded = {
  ok: false;
  code: "DRAFT_UPGRADED";
  message: string;
  data?: HomepageStudioWorkspaceInvalid;
};

export type StudioOperationStaleFingerprint = {
  ok: false;
  code: "STALE_FINGERPRINT";
  message: string;
};

export type StudioOperationVersionMismatch = {
  ok: false;
  code: "VERSION_MISMATCH";
  message: string;
  storedSchemaVersion?: 1 | 2;
  requestedSchemaVersion?: 1 | 2;
};

export type StudioOperationUnsupportedSchemaVersion = {
  ok: false;
  code: "UNSUPPORTED_SCHEMA_VERSION";
  message: string;
  data?: HomepageStudioWorkspaceInvalid;
};

/**
 * Result of the internal version-aware loader and version 2 save.
 * Version 1 canvas operations keep `StudioOperationResult` and do not
 * return these extra codes.
 */
export type VersionedDraftOperationResult<T> =
  | StudioOperationResult<T>
  | StudioOperationStaleFingerprint
  | StudioOperationVersionMismatch
  | StudioOperationUnsupportedSchemaVersion;

/**
 * A stored draft parsed by its own schemaVersion.
 * Version 1 and version 2 are different documents. Callers branch on
 * `schemaVersion` before reading `document`.
 */
export type VersionedHomepageStudioDraft = {
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  /**
   * Hash of this draft under its own schema version.
   * Version 1 is the existing content fingerprint. Version 2 includes links.
   * This is not `baselineContentFingerprint`.
   */
  draftFingerprint: string;
  draftUpdatedAt: string | null;
  draftUpdatedByEmail: string | null;
} & (
  | { schemaVersion: 1; document: HomepageStudioDocument }
  | { schemaVersion: 2; document: HomepageStudioDocumentV2 }
);

export type StudioOperationResult<T> =
  | StudioOperationOk<T>
  | StudioOperationUnauthorized
  | StudioOperationConflict
  | StudioOperationInvalid
  | StudioOperationNotFound
  | StudioOperationUnavailable
  | StudioOperationUnsupportedContent
  | StudioOperationDraftUpgraded
  | StudioOperationError;

/**
 * Client-only contract for discarding unsaved local edits.
 * Server never receives "discard local" — reload persisted draft instead.
 */
export type DiscardLocalUnsavedContract = {
  action: "discard-local-unsaved";
  serverMutation: false;
  instruction: string;
};
