"use server";

import { z } from "zod";
import { auth } from "@/lib/auth";
import {
  customButtonsFailureMessage,
  type CustomButtonsReviewResult,
  type EnableCustomButtonsInput,
  type EnableCustomButtonsResult,
} from "@/lib/homepage-studio/custom-buttons";
import { readHomepageStudioSchemaVersion } from "@/lib/homepage-studio/document-version";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import { isHomepageStudioPrivatePreviewEnabled } from "@/lib/homepage-studio/flags";
import {
  ensureHomepageStudioWorkspace,
  loadVersionedHomepageStudioDraft,
  saveHomepageStudioDraft,
  saveVersionedHomepageStudioDraft,
} from "@/lib/homepage-studio/service";
import {
  reviewHomepageStudioDraftUpgrade,
  upgradeHomepageStudioDraftToV2,
} from "@/lib/homepage-studio/upgrade-draft";
import type { EnsureOutcome, SaveOutcome } from "@/lib/homepage-studio/canvas-state";
import type { LoadDraftOutcome } from "@/lib/homepage-studio/canvas-save-flow";
import { resolveDesignActor } from "@/lib/site-design/actor";

/**
 * Server actions for the canvas Design workspace (H5).
 *
 * Boundaries:
 * - Reachable only through the flag-gated canvas page (the page passes these
 *   to the client workspace); each action ALSO re-checks the flag and the
 *   Editor/Developer session — never trust the client.
 * - Save and load call the private-draft service. Enable custom buttons calls
 *   the existing upgrade service after the operator reviews the profile links.
 *   None of these write the public CMS, SiteDesign, profile URL columns, or
 *   publish fields, and none revalidate public caches.
 * - Failures map to explicit codes; there is no alternate store.
 */

const DISABLED = {
  ok: false as const,
  code: "WORKSPACE_DISABLED",
  message: "The canvas Design workspace is not enabled.",
};

async function actorOrNull() {
  if (!isHomepageStudioPrivatePreviewEnabled()) return null;
  return resolveDesignActor(await auth());
}

function unauthorizedOrDisabled() {
  return isHomepageStudioPrivatePreviewEnabled()
    ? {
        ok: false as const,
        code: "UNAUTHORIZED",
        message: "Sign in as an editor or developer to save Homepage Studio drafts.",
      }
    : DISABLED;
}

const saveSchema = z.object({
  expectedDraftRevision: z.number().int().min(0),
  expectedDraftFingerprint: z.string().nullable().optional(),
  document: z.unknown(),
});

function failureOutcome(
  result: { code: string; message: string; actualDraftRevision?: number; issues?: string[] },
): SaveOutcome {
  return {
    ok: false,
    code: result.code,
    message: result.message,
    actualDraftRevision:
      result.code === "CONFLICT" ? result.actualDraftRevision : undefined,
    issues: result.code === "INVALID_DOCUMENT" || result.code === "INVALID_DRAFT"
      ? result.issues
      : undefined,
  };
}

/**
 * Save the canvas document with the service that matches its version.
 * A version 1 document never upgrades. A version 2 document never downgrades.
 */
export async function saveHomepageStudioDraftAction(
  input: unknown,
): Promise<SaveOutcome> {
  const actor = await actorOrNull();
  if (!actor) return unauthorizedOrDisabled();

  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT",
      message: "Save request was malformed.",
    };
  }

  const version = readHomepageStudioSchemaVersion(parsed.data.document);
  if (!version.ok) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT",
      message: "This draft could not be saved because its format was not recognized.",
    };
  }

  if (version.schemaVersion === 2) {
    const fingerprint = parsed.data.expectedDraftFingerprint;
    if (!fingerprint) {
      return {
        ok: false,
        code: "STALE_FINGERPRINT",
        message: "The saved draft could not be confirmed. Nothing was saved.",
      };
    }
    const saved = await saveVersionedHomepageStudioDraft({
      actor,
      document: parsed.data.document,
      expectedDraftRevision: parsed.data.expectedDraftRevision,
      expectedDraftFingerprint: fingerprint,
    });
    if (!saved.ok) return failureOutcome(saved);
    return {
      ok: true,
      data: {
        document: saved.data.document,
        draftRevision: saved.data.draftRevision,
        draftFingerprint: saved.data.draftFingerprint,
        publishedRevision: saved.data.publishedRevision,
        baselineCanonicalEpoch: saved.data.baselineCanonicalEpoch,
        baselineContentFingerprint: saved.data.baselineContentFingerprint,
      },
    };
  }

  const saved = await saveHomepageStudioDraft({
    actor,
    document: parsed.data.document,
    expectedDraftRevision: parsed.data.expectedDraftRevision,
  });
  if (!saved.ok) return failureOutcome(saved);
  return {
    ok: true,
    data: {
      document: saved.data.document,
      draftRevision: saved.data.draftRevision,
      draftFingerprint: fingerprintHomepageStudioContent(saved.data.document.content),
      publishedRevision: saved.data.publishedRevision,
      baselineCanonicalEpoch: saved.data.baselineCanonicalEpoch,
      baselineContentFingerprint: saved.data.baselineContentFingerprint,
    },
  };
}

export async function loadHomepageStudioDraftAction(): Promise<LoadDraftOutcome> {
  const actor = await actorOrNull();
  if (!actor) return unauthorizedOrDisabled();

  const result = await loadVersionedHomepageStudioDraft(actor);
  if (result.ok) {
    return {
      ok: true,
      data: {
        document: result.data.document,
        draftRevision: result.data.draftRevision,
        draftFingerprint: result.data.draftFingerprint,
      },
    };
  }
  return {
    ok: false,
    code: result.code,
    message:
      result.code === "INVALID_DRAFT" || result.code === "UNSUPPORTED_SCHEMA_VERSION"
        ? "The saved draft could not be opened. It was left unchanged."
        : result.message,
  };
}

/**
 * Explicit operator action: create the private draft row. Never invoked by
 * merely visiting the canvas.
 */
export async function ensureHomepageStudioDraftAction(): Promise<EnsureOutcome> {
  const actor = await actorOrNull();
  if (!actor) return unauthorizedOrDisabled();

  const result = await ensureHomepageStudioWorkspace(actor);
  if (result.ok && "document" in result.data) {
    return {
      ok: true,
      data: {
        document: result.data.document,
        draftRevision: result.data.draftRevision,
        publishedRevision: result.data.publishedRevision,
        baselineCanonicalEpoch: result.data.baselineCanonicalEpoch,
        baselineContentFingerprint: result.data.baselineContentFingerprint,
        draftUpdatedAt: result.data.draftUpdatedAt,
        draftUpdatedByEmail: result.data.draftUpdatedByEmail,
      },
    };
  }
  return {
    ok: false,
    code: result.ok ? "INVALID_DRAFT" : result.code,
    message: result.ok
      ? "Stored Homepage Studio draft failed validation."
      : result.message,
  };
}

const enableCustomButtonsSchema = z.object({
  expectedDraftRevision: z.number().int().min(0),
  expectedDraftFingerprint: z.string().min(1),
  expectedHeadwayUrl: z.string(),
  expectedPsychologyTodayUrl: z.string(),
});

function reviewFailure(result: {
  code: string;
  headwayUrl?: string;
  psychologyTodayUrl?: string;
}): CustomButtonsReviewResult {
  return {
    ok: false,
    code: result.code,
    message: customButtonsFailureMessage(result.code),
    headwayUrl: result.headwayUrl,
    psychologyTodayUrl: result.psychologyTodayUrl,
  };
}

/**
 * Read the saved draft and the exact profile booking links. Does not write.
 */
export async function reviewHomepageStudioCustomButtonsAction(): Promise<CustomButtonsReviewResult> {
  const actor = await actorOrNull();
  if (!actor) {
    return reviewFailure({
      code: isHomepageStudioPrivatePreviewEnabled() ? "UNAUTHORIZED" : "WORKSPACE_DISABLED",
    });
  }

  const reviewed = await reviewHomepageStudioDraftUpgrade(actor);
  if (!reviewed.ok) return reviewFailure(reviewed);
  if (reviewed.status === "enabled") {
    return {
      ok: true,
      status: "enabled",
      document: reviewed.document,
      draftRevision: reviewed.draftRevision,
      draftFingerprint: reviewed.draftFingerprint,
    };
  }
  return {
    ok: true,
    status: "ready",
    draftRevision: reviewed.draftRevision,
    draftFingerprint: reviewed.draftFingerprint,
    headwayUrl: reviewed.headwayUrl,
    psychologyTodayUrl: reviewed.psychologyTodayUrl,
    headway: reviewed.headway,
  };
}

/**
 * Copy the reviewed profile links into the private draft.
 * The upgrade service rechecks the revision, fingerprint, and exact URL strings.
 */
export async function enableHomepageStudioCustomButtonsAction(
  input: EnableCustomButtonsInput,
): Promise<EnableCustomButtonsResult> {
  const actor = await actorOrNull();
  if (!actor) {
    return {
      ok: false,
      code: isHomepageStudioPrivatePreviewEnabled() ? "UNAUTHORIZED" : "WORKSPACE_DISABLED",
      message: customButtonsFailureMessage(
        isHomepageStudioPrivatePreviewEnabled() ? "UNAUTHORIZED" : "WORKSPACE_DISABLED",
      ),
    };
  }

  const parsed = enableCustomButtonsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT",
      message: "The review could not be confirmed. Nothing was changed.",
    };
  }

  const upgraded = await upgradeHomepageStudioDraftToV2({
    actor,
    expectedDraftRevision: parsed.data.expectedDraftRevision,
    expectedDraftFingerprint: parsed.data.expectedDraftFingerprint,
    expectedHeadwayUrl: parsed.data.expectedHeadwayUrl,
    expectedPsychologyTodayUrl: parsed.data.expectedPsychologyTodayUrl,
  });

  if (upgraded.ok) {
    return {
      ok: true,
      status: "upgraded",
      document: upgraded.data.document,
      draftRevision: upgraded.data.draftRevision,
      draftFingerprint: upgraded.data.draftFingerprint,
    };
  }

  if (upgraded.code === "ALREADY_UPGRADED") {
    const loaded = await loadVersionedHomepageStudioDraft(actor);
    if (
      loaded.ok &&
      loaded.data.document.schemaVersion === 2 &&
      loaded.data.draftRevision === upgraded.actualDraftRevision
    ) {
      return {
        ok: true,
        status: "enabled",
        document: loaded.data.document,
        draftRevision: loaded.data.draftRevision,
        draftFingerprint: loaded.data.draftFingerprint,
      };
    }
    return {
      ok: false,
      code: "ERROR",
      message:
        "Custom buttons are already enabled, but the draft could not be opened. Nothing was changed.",
    };
  }

  return {
    ok: false,
    code: upgraded.code,
    message: customButtonsFailureMessage(upgraded.code),
  };
}
