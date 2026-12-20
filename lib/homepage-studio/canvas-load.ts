import { CanonicalContentIncompatibleError } from "@/lib/homepage-studio/canonical-compat";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import {
  loadLiveHomepageStudioContent,
  resolveDesignForStudioBaseline,
} from "@/lib/homepage-studio/live-content";
import {
  getHomepageStudioStatus,
  loadVersionedHomepageStudioDraft,
} from "@/lib/homepage-studio/service";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  type HomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import type {
  CanvasDriftStatus,
  CanvasInitialLoad,
} from "@/lib/homepage-studio/canvas-state";
import type {
  StudioActor,
  VersionedDraftOperationResult,
  VersionedHomepageStudioDraft,
} from "@/lib/homepage-studio/types";
import { prisma } from "@/lib/prisma";

/**
 * Read-only initial load for the canvas workspace (server only).
 *
 * - NEVER calls ensureHomepageStudioWorkspace: visiting the canvas must not
 *   create H3 rows. Initialization is an explicit button on the client.
 * - NEVER writes CMS, SiteDesign, or HomepageStudio tables.
 * - Missing H0 tables surface as an explicit `unavailable` storage state.
 * - A stored version 2 draft loads as version 2. It is never treated as
 *   missing storage, and the live page is not opened in its place.
 * - A corrupt or unsupported stored draft locks editing. The live page is
 *   not copied into the editor.
 * - Live document is a plain (non-locking) read used only when no draft row
 *   exists, or when the draft tables themselves are absent.
 */

export function interpretVersionedCanvasLoad(
  loaded: VersionedDraftOperationResult<VersionedHomepageStudioDraft>,
  context: {
    liveDocument: HomepageStudioDocument | null;
    liveError: string | null;
    drift: CanvasDriftStatus | null;
  },
): CanvasInitialLoad {
  const { liveDocument, liveError } = context;

  if (loaded.ok) {
    const data = loaded.data;
    return {
      storage: { kind: "persisted" },
      persisted: {
        document: data.document,
        draftRevision: data.draftRevision,
        draftFingerprint: data.draftFingerprint,
        publishedRevision: data.publishedRevision,
        baselineCanonicalEpoch: data.baselineCanonicalEpoch,
        baselineContentFingerprint: data.baselineContentFingerprint,
        draftUpdatedAt: data.draftUpdatedAt,
        draftUpdatedByEmail: data.draftUpdatedByEmail,
      },
      liveDocument,
      liveError,
      drift: context.drift,
    };
  }

  switch (loaded.code) {
    case "NOT_FOUND":
      return {
        storage: { kind: "not-initialized", message: loaded.message },
        persisted: null,
        liveDocument,
        liveError,
        drift: null,
      };
    case "INVALID_DRAFT":
      return {
        storage: {
          kind: "invalid-draft",
          message:
            "This saved draft could not be read. It was left unchanged, and the live website was not opened in its place.",
          issues: loaded.issues ?? [],
        },
        persisted: null,
        liveDocument,
        liveError,
        drift: null,
      };
    case "UNSUPPORTED_SCHEMA_VERSION":
      return {
        storage: {
          kind: "unsupported-version",
          message:
            "This saved draft uses a format this editor cannot open. It was left unchanged, and the live website was not opened in its place.",
        },
        persisted: null,
        liveDocument,
        liveError,
        drift: null,
      };
    case "UNAUTHORIZED":
      return {
        storage: { kind: "unauthorized", message: loaded.message },
        persisted: null,
        liveDocument: null,
        liveError,
        drift: null,
      };
    case "TABLES_MISSING":
    case "EPOCH_UNAVAILABLE":
    case "CMS_UNAVAILABLE":
      return {
        storage: {
          kind: "unavailable",
          code: loaded.code,
          message: loaded.message,
        },
        persisted: null,
        liveDocument,
        liveError,
        drift: null,
      };
    default:
      return {
        storage: {
          kind: "unreadable",
          message:
            "The saved draft could not be opened. The live website was not opened in its place.",
        },
        persisted: null,
        liveDocument,
        liveError,
        drift: null,
      };
  }
}

export async function loadHomepageStudioCanvasInitial(
  actor: StudioActor | null,
): Promise<CanvasInitialLoad> {
  let liveDocument: HomepageStudioDocument | null = null;
  let liveError: string | null = null;
  try {
    const content = await loadLiveHomepageStudioContent(prisma);
    const { design } = await resolveDesignForStudioBaseline(prisma);
    liveDocument = {
      schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION,
      content,
      design,
    };
    // Fingerprint is computed to prove the projection is stable/valid.
    fingerprintHomepageStudioContent(content);
  } catch (error) {
    // H5.4 (F2): name the unsupported values; nothing was changed or removed.
    liveError =
      error instanceof CanonicalContentIncompatibleError
        ? `${error.message} Comparison with live is unavailable until then.`
        : "The live homepage document could not be projected from the CMS. Comparison with live is unavailable.";
  }

  const loaded = await loadVersionedHomepageStudioDraft(actor);
  let drift: CanvasDriftStatus | null = null;
  if (loaded.ok) {
    const status = await getHomepageStudioStatus(actor);
    if (status.ok) {
      drift = {
        contentFingerprintDrift: status.data.contentFingerprintDrift,
        canonicalEpochDrift: status.data.canonicalEpochDrift,
        liveCanonicalEpoch: status.data.liveCanonicalEpoch,
      };
    }
  }
  return interpretVersionedCanvasLoad(loaded, { liveDocument, liveError, drift });
}
