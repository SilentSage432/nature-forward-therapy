/**
 * Authenticated buttons-only publication boundary (NFT-STUDIO-009-H6-F).
 *
 * This module is not a server action and has no "use server" directive.
 * The Studio buttons action may call it with the publication request only.
 * That action must not forward a client-supplied actor, role, draft, or
 * dependency object. Admin components do not import this module.
 *
 * The buttons flag is independent of unified publication and of the
 * canonical-epoch CMS flag. While it is off, this function returns before
 * authentication and before the writer.
 *
 * Injected dependencies are ignored when NODE_ENV is production.
 */

import { auth } from "@/lib/auth";
import { BUTTON_PUBLICATION_GENERATION_MAX } from "@/lib/homepage-studio/button-publication-generation";
import {
  commitButtonsPublication,
  type ButtonsPublicationInput,
  type ButtonsPublicationResult,
} from "@/lib/homepage-studio/buttons-publication-writer";
import { isHomepageStudioButtonsPublishEnabled } from "@/lib/homepage-studio/flags";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";
import { isEditor } from "@/lib/rbac";

export const BUTTONS_PUBLICATION_UNKNOWN_MESSAGE =
  "The publication result could not be confirmed. Refresh the publication generation and canonical epoch, review the latest buttons publication audit, and do not retry until that review is done.";

const REQUEST_FIELDS = [
  "expectedDraftRevision",
  "expectedCanonicalEpoch",
  "expectedGeneration",
] as const;

export type ButtonsPublicationRequest = {
  expectedDraftRevision: number;
  expectedCanonicalEpoch: number;
  expectedGeneration: number;
};

export type ButtonsPublicationSession = {
  user?: {
    id?: string | null;
    email?: string | null;
    role?: string | null;
  } | null;
} | null;

export type ButtonsPublicationConflictReason =
  | "STALE_REVISION"
  | "STALE_GENERATION"
  | "STALE_EPOCH"
  | "GENERATION_OVERFLOW"
  | "CONFLICT";

export type ButtonsPublicationUnavailableReason = "WORKSPACE_MISSING" | "EPOCH_UNAVAILABLE";

/** Safe for an administrator to read. No draft body, URL, SQL, or session secret. */
export type ButtonsPublicationBoundaryResult =
  | {
      ok: true;
      code: "SUCCESS";
      draftRevision: number;
      previousGeneration: number;
      generation: number;
      previousCanonicalEpoch: number;
      canonicalEpoch: number;
      destinationCount: number;
      placementCount: number;
    }
  | { ok: false; code: "DISABLED"; message: string }
  | { ok: false; code: "UNAUTHENTICATED"; message: string }
  | { ok: false; code: "FORBIDDEN"; message: string }
  | { ok: false; code: "INVALID_REQUEST"; message: string }
  | { ok: false; code: "CONFLICT"; reason: ButtonsPublicationConflictReason; message: string }
  | {
      ok: false;
      code: "UNAVAILABLE";
      reason: ButtonsPublicationUnavailableReason;
      message: string;
    }
  | { ok: false; code: "UNKNOWN_OUTCOME"; message: string };

export type ButtonsPublicationDependencies = {
  enabled?: () => boolean;
  readSession?: () => Promise<ButtonsPublicationSession>;
  commit?: (input: ButtonsPublicationInput) => Promise<ButtonsPublicationResult>;
};

function disabled(): ButtonsPublicationBoundaryResult {
  return {
    ok: false,
    code: "DISABLED",
    message: "Buttons publication is not enabled. Nothing was written.",
  };
}

function unauthenticated(): ButtonsPublicationBoundaryResult {
  return {
    ok: false,
    code: "UNAUTHENTICATED",
    message: "Sign in as an editor or developer before publishing Studio buttons.",
  };
}

function forbidden(): ButtonsPublicationBoundaryResult {
  return {
    ok: false,
    code: "FORBIDDEN",
    message: "This account cannot publish Studio buttons. Nothing was written.",
  };
}

function invalid(message: string): ButtonsPublicationBoundaryResult {
  return { ok: false, code: "INVALID_REQUEST", message };
}

function unknownOutcome(): ButtonsPublicationBoundaryResult {
  return { ok: false, code: "UNKNOWN_OUTCOME", message: BUTTONS_PUBLICATION_UNKNOWN_MESSAGE };
}

function wholeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function classifySession(
  session: ButtonsPublicationSession,
): { ok: true; actor: { id: string; email: string } } | { ok: false; code: "UNAUTHENTICATED" | "FORBIDDEN" } {
  const user = session?.user;
  if (!user) return { ok: false, code: "UNAUTHENTICATED" };
  if (typeof user.id !== "string" || !user.id || user.id.trim() !== user.id) {
    return { ok: false, code: "UNAUTHENTICATED" };
  }
  if (typeof user.email !== "string" || !user.email || user.email.trim() !== user.email) {
    return { ok: false, code: "UNAUTHENTICATED" };
  }
  if (!isEditor(user.role as "EDITOR" | "DEVELOPER" | null | undefined)) {
    return { ok: false, code: "FORBIDDEN" };
  }
  return { ok: true, actor: { id: user.id, email: user.email } };
}

function parseRequest(
  request: unknown,
): { ok: true; value: ButtonsPublicationRequest } | { ok: false; message: string } {
  if (!request || typeof request !== "object" || Array.isArray(request)) {
    return { ok: false, message: "The publication request must be an object. Nothing was written." };
  }
  const record = request as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.some((key) => !REQUEST_FIELDS.includes(key as (typeof REQUEST_FIELDS)[number]))) {
    return {
      ok: false,
      message: "The publication request contains a field this boundary does not accept. Nothing was written.",
    };
  }
  for (const field of REQUEST_FIELDS) {
    if (!wholeNumber(record[field])) {
      return {
        ok: false,
        message: "Draft revision, canonical epoch, and publication generation must be whole numbers. Nothing was written.",
      };
    }
  }
  return {
    ok: true,
    value: {
      expectedDraftRevision: record.expectedDraftRevision as number,
      expectedCanonicalEpoch: record.expectedCanonicalEpoch as number,
      expectedGeneration: record.expectedGeneration as number,
    },
  };
}

function mapWriter(result: ButtonsPublicationResult): ButtonsPublicationBoundaryResult {
  if (result.ok) {
    return {
      ok: true,
      code: "SUCCESS",
      draftRevision: result.draftRevision,
      previousGeneration: result.previousGeneration,
      generation: result.generation,
      previousCanonicalEpoch: result.previousCanonicalEpoch,
      canonicalEpoch: result.canonicalEpoch,
      destinationCount: result.destinationCount,
      placementCount: result.placementCount,
    };
  }
  if (
    result.code === "STALE_REVISION" ||
    result.code === "STALE_GENERATION" ||
    result.code === "STALE_EPOCH" ||
    result.code === "GENERATION_OVERFLOW" ||
    result.code === "CONFLICT"
  ) {
    return {
      ok: false,
      code: "CONFLICT",
      reason: result.code,
      message:
        "The publication preconditions changed. Refresh the draft revision, publication generation, and canonical epoch before trying again. Nothing was written.",
    };
  }
  if (result.code === "WORKSPACE_MISSING" || result.code === "EPOCH_UNAVAILABLE") {
    return {
      ok: false,
      code: "UNAVAILABLE",
      reason: result.code,
      message: "Studio buttons cannot be published right now. Nothing was written.",
    };
  }
  if (result.code === "INVALID_DRAFT") {
    return invalid("The stored Studio draft cannot be published. Nothing was written.");
  }
  if (result.code === "ACTOR_REQUIRED") return forbidden();
  return invalid("The publication request was rejected. Nothing was written.");
}

function liveDependencies(): Required<ButtonsPublicationDependencies> {
  return {
    enabled: isHomepageStudioButtonsPublishEnabled,
    readSession: async () => auth(),
    commit: (input) => commitButtonsPublication(input),
  };
}

function resolveDependencies(
  dependencies: ButtonsPublicationDependencies | undefined,
): Required<ButtonsPublicationDependencies> {
  const live = liveDependencies();
  if (!dependencies || process.env.NODE_ENV === "production") return live;
  return {
    enabled: dependencies.enabled ?? live.enabled,
    readSession: dependencies.readSession ?? live.readSession,
    commit: dependencies.commit ?? live.commit,
  };
}

/**
 * Publish the stored Studio draft's buttons for the signed-in editor or developer.
 * The request cannot supply the actor, the draft, or a workspace key.
 * A thrown writer error is an unknown outcome: this function does not retry.
 */
export async function publishHomepageStudioButtons(
  request: unknown,
  dependencies?: ButtonsPublicationDependencies,
): Promise<ButtonsPublicationBoundaryResult> {
  const io = resolveDependencies(dependencies);
  if (!io.enabled()) return disabled();

  let session: ButtonsPublicationSession;
  try {
    session = await io.readSession();
  } catch {
    return unauthenticated();
  }

  const actor = classifySession(session);
  if (!actor.ok) return actor.code === "UNAUTHENTICATED" ? unauthenticated() : forbidden();

  const parsed = parseRequest(request);
  if (!parsed.ok) return invalid(parsed.message);
  if (parsed.value.expectedGeneration >= BUTTON_PUBLICATION_GENERATION_MAX) {
    return {
      ok: false,
      code: "CONFLICT",
      reason: "GENERATION_OVERFLOW",
      message:
        "Button publication generation cannot advance past 2147483647. Refresh the publication state. Nothing was written.",
    };
  }

  try {
    const written = await io.commit({
      actor: actor.actor,
      workspaceKey: HOMEPAGE_STUDIO_STATE_KEY,
      expectedDraftRevision: parsed.value.expectedDraftRevision,
      expectedCanonicalEpoch: parsed.value.expectedCanonicalEpoch,
      expectedGeneration: parsed.value.expectedGeneration,
    });
    return mapWriter(written);
  } catch {
    return unknownOutcome();
  }
}
