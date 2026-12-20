import {
  parseHomepageStudioDocumentByVersion,
  type HomepageStudioDocumentVersioned,
  type HomepageStudioVersionedParseResult,
} from "@/lib/homepage-studio/document-version";
import type { HomepageStudioParseFailure } from "@/lib/homepage-studio/schema";

/**
 * Preview document precedence for an authenticated Studio editing session:
 * 1. Validated unsaved client document
 * 2. Persisted unified private draft
 * 3. Current canonical live document
 *
 * Invalid private documents must surface as errors — never silent live fallback.
 */

export type PreviewDocumentSource =
  | "unsaved-client"
  | "persisted-draft"
  | "canonical-live";

export type ResolvePreviewDocumentInput = {
  /** Latest local editor document (may be dirty). */
  unsavedClientDocument?: unknown | null;
  /** Persisted H3 private draft document, if already loaded. */
  persistedDraftDocument?: unknown | null;
  /** Canonical live HomepageStudioDocument projection (content+design). */
  canonicalLiveDocument?: unknown | null;
};

export type ResolvePreviewDocumentSuccess = {
  ok: true;
  document: HomepageStudioDocumentVersioned;
  source: PreviewDocumentSource;
};

export type ResolvePreviewDocumentFailure = {
  ok: false;
  /**
   * Which candidate failed when a higher-priority private document was present
   * but invalid. Live fallback is suppressed in that case.
   */
  blockedSource: "unsaved-client" | "persisted-draft";
  parse: HomepageStudioParseFailure;
  message: string;
};

export type ResolvePreviewDocumentResult =
  | ResolvePreviewDocumentSuccess
  | ResolvePreviewDocumentFailure
  | {
      ok: false;
      blockedSource: "none";
      message: string;
    };

function tryParse(
  value: unknown | null | undefined,
): HomepageStudioVersionedParseResult | null {
  if (value == null) return null;
  return parseHomepageStudioDocumentByVersion(value);
}

/**
 * Resolve which document the private preview should render.
 * Does not load H3 workspace, CMS, or SiteDesign — caller supplies candidates.
 */
export function resolveHomepageStudioPreviewDocument(
  input: ResolvePreviewDocumentInput,
): ResolvePreviewDocumentResult {
  const unsaved = tryParse(input.unsavedClientDocument);
  if (unsaved) {
    if (unsaved.ok) {
      return {
        ok: true,
        document: unsaved.document,
        source: "unsaved-client",
      };
    }
    return {
      ok: false,
      blockedSource: "unsaved-client",
      parse: unsaved,
      message:
        "Unsaved Homepage Studio document is invalid. Fix validation errors before preview can render. Live content was not substituted.",
    };
  }

  const draft = tryParse(input.persistedDraftDocument);
  if (draft) {
    if (draft.ok) {
      return {
        ok: true,
        document: draft.document,
        source: "persisted-draft",
      };
    }
    return {
      ok: false,
      blockedSource: "persisted-draft",
      parse: draft,
      message:
        "Persisted Homepage Studio draft is invalid. Repair or reset the private draft. Live content was not substituted.",
    };
  }

  const live = tryParse(input.canonicalLiveDocument);
  if (live?.ok) {
    return {
      ok: true,
      document: live.document,
      source: "canonical-live",
    };
  }

  return {
    ok: false,
    blockedSource: "none",
    message:
      "No valid Homepage Studio preview document is available (unsaved, persisted draft, and live candidates are all missing or invalid).",
  };
}
