"use server";

import { z } from "zod";
import { auth } from "@/lib/auth";
import { isHomepageStudioPrivatePreviewEnabled } from "@/lib/homepage-studio/flags";
import {
  ensureHomepageStudioWorkspace,
  loadHomepageStudioWorkspace,
  saveHomepageStudioDraft,
} from "@/lib/homepage-studio/service";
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
 * - They call the H3 private-draft service only. They never write the public
 *   CMS, SiteDesign draft/published state, or HomepageStudio publish fields,
 *   and never revalidate public caches.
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
  document: z.unknown(),
});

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

  const result = await saveHomepageStudioDraft({
    actor,
    document: parsed.data.document,
    expectedDraftRevision: parsed.data.expectedDraftRevision,
  });

  if (result.ok) return { ok: true, data: result.data };
  return {
    ok: false,
    code: result.code,
    message: result.message,
    actualDraftRevision:
      result.code === "CONFLICT" ? result.actualDraftRevision : undefined,
    issues: result.code === "INVALID_DOCUMENT" ? result.issues : undefined,
  };
}

export async function loadHomepageStudioDraftAction(): Promise<LoadDraftOutcome> {
  const actor = await actorOrNull();
  if (!actor) return unauthorizedOrDisabled();

  const result = await loadHomepageStudioWorkspace(actor);
  if (result.ok && "document" in result.data) {
    return {
      ok: true,
      data: {
        document: result.data.document,
        draftRevision: result.data.draftRevision,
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
