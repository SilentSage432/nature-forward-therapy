import { CanonicalContentIncompatibleError } from "@/lib/homepage-studio/canonical-compat";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import {
  loadLiveHomepageStudioContent,
  resolveDesignForStudioBaseline,
} from "@/lib/homepage-studio/live-content";
import {
  getHomepageStudioStatus,
  loadHomepageStudioWorkspace,
} from "@/lib/homepage-studio/service";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  type HomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import type { CanvasInitialLoad } from "@/lib/homepage-studio/canvas-state";
import type { StudioActor } from "@/lib/homepage-studio/types";
import { prisma } from "@/lib/prisma";

/**
 * Read-only initial load for the canvas workspace (server only).
 *
 * - NEVER calls ensureHomepageStudioWorkspace: visiting the canvas must not
 *   create H3 rows. Initialization is an explicit button on the client.
 * - NEVER writes CMS, SiteDesign, or HomepageStudio tables.
 * - Missing H0 tables surface as an explicit `unavailable` storage state.
 * - Live document is a plain (non-locking) read used only as a local editing
 *   baseline and for the "differs from live" indicator.
 */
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

  const loaded = await loadHomepageStudioWorkspace(actor);

  if (loaded.ok) {
    const data = loaded.data;
    if (!("document" in data)) {
      return {
        storage: {
          kind: "invalid-draft",
          message: "Stored Homepage Studio draft failed validation.",
          issues: data.issues ?? [],
        },
        persisted: null,
        liveDocument,
        liveError,
        drift: null,
      };
    }

    const status = await getHomepageStudioStatus(actor);
    return {
      storage: { kind: "persisted" },
      persisted: {
        document: data.document,
        draftRevision: data.draftRevision,
        publishedRevision: data.publishedRevision,
        baselineCanonicalEpoch: data.baselineCanonicalEpoch,
        baselineContentFingerprint: data.baselineContentFingerprint,
        draftUpdatedAt: data.draftUpdatedAt,
        draftUpdatedByEmail: data.draftUpdatedByEmail,
      },
      liveDocument,
      liveError,
      drift: status.ok
        ? {
            contentFingerprintDrift: status.data.contentFingerprintDrift,
            canonicalEpochDrift: status.data.canonicalEpochDrift,
            liveCanonicalEpoch: status.data.liveCanonicalEpoch,
          }
        : null,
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
          message: loaded.message,
          issues: loaded.issues ?? [],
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
    default:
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
  }
}
