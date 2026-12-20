/**
 * Server-side buttons publication review and adapter (NFT-STUDIO-009-H6-G).
 *
 * The review reads the stored version 2 draft. It does not accept a
 * client document. The adapter checks the buttons flag and the request
 * shape, then calls publishHomepageStudioButtons. It does not write link
 * rows, advance counters, or advance the canonical epoch itself.
 *
 * Public cache revalidation is intentionally absent. Hero, Contact, and
 * article pages do not read this snapshot yet. A later tranche that
 * connects the public reader should refresh the site-content cache tag,
 * the homepage, and article pages after a successful commit. A cache
 * refresh failure must not turn a completed commit into an unknown
 * outcome and must not roll it back.
 *
 * Injected dependencies are ignored when NODE_ENV is production.
 */

import { auth } from "@/lib/auth";
import { planButtonsPublication } from "@/lib/homepage-studio/buttons-publication-plan";
import {
  publishHomepageStudioButtons,
  type ButtonsPublicationDependencies,
  type ButtonsPublicationSession,
} from "@/lib/homepage-studio/buttons-publication";
import {
  buttonsCommitRequest,
  disabledButtonsCommitReview,
  disabledButtonsPublication,
  rejectButtonsPublicationRequest,
  type ButtonsCommitOutcome,
  type ButtonsCommitReview,
} from "@/lib/homepage-studio/buttons-commit";
import { HOMEPAGE_CANONICAL_EPOCH_KEY } from "@/lib/homepage-studio/canonical-epoch";
import { isHomepageStudioButtonsPublishEnabled } from "@/lib/homepage-studio/flags";
import { prisma } from "@/lib/prisma";
import { isEditor } from "@/lib/rbac";
import { HOMEPAGE_STUDIO_STATE_KEY } from "@/lib/homepage-studio/types";

export type ButtonsCommitSnapshot = {
  workspaceCount: number;
  draft: unknown;
  draftRevision: number | null;
  generation: number | null;
  epochCount: number;
  epoch: number | null;
};

type ReviewDependencies = {
  enabled?: () => boolean;
  readSession?: () => Promise<ButtonsPublicationSession>;
  readSnapshot?: () => Promise<ButtonsCommitSnapshot>;
};

const SURFACE_LABEL = {
  hero: "Hero",
  contact: "Contact",
  article: "Article",
} as const;

function whole(value: unknown): number | null {
  if (typeof value === "bigint") {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(0)) return null;
    value = Number(value);
  }
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return value;
  return null;
}

function unavailable(message: string): ButtonsCommitReview {
  return { ok: false, code: "UNAVAILABLE", message };
}

export function projectButtonsCommitReview(snapshot: ButtonsCommitSnapshot): ButtonsCommitReview {
  const workspaceCount = whole(snapshot.workspaceCount);
  const epochCount = whole(snapshot.epochCount);
  if (workspaceCount !== 1) {
    return unavailable(
      "The Studio workspace is not available. Button publication stays off until it can be read.",
    );
  }
  const draftRevision = whole(snapshot.draftRevision);
  const generation = whole(snapshot.generation);
  const epoch = epochCount === 1 ? whole(snapshot.epoch) : null;
  if (draftRevision === null || generation === null || epoch === null) {
    return unavailable(
      "The saved draft revision, publication generation, or canonical epoch could not be read. Button publication stays off.",
    );
  }

  const planned = planButtonsPublication(snapshot.draft);
  if (!planned.ok) {
    return {
      ok: false,
      code: "NOT_READY",
      message: "The saved draft cannot be published. Nothing was written.",
      findings: planned.issues.slice(0, 8),
    };
  }

  const buttons = planned.plan.placements.map((placement) => {
    const destination = planned.plan.destinations.find((item) => item.id === placement.linkId);
    return {
      surface: placement.surface,
      label: placement.label,
      destination: destination?.url ?? "",
      visible: placement.visible,
      emphasis: placement.emphasis,
      enabled: destination?.enabled ?? false,
    };
  });
  const findings: string[] = [];
  for (const surface of planned.plan.surfaces) {
    if (surface.intentionallyEmpty) {
      findings.push(`${SURFACE_LABEL[surface.surface]} will show no button.`);
    }
  }
  if (planned.plan.omittedUnreferencedDestinationIds.length > 0) {
    const count = planned.plan.omittedUnreferencedDestinationIds.length;
    findings.push(
      `${count} saved destination${count === 1 ? "" : "s"} have no placement and will not be committed.`,
    );
  }
  if (findings.length === 0) findings.push("No validation findings.");

  return {
    ok: true,
    code: "READY",
    expectedDraftRevision: draftRevision,
    expectedCanonicalEpoch: epoch,
    expectedGeneration: generation,
    visibleButtonCount: planned.plan.surfaces.reduce(
      (count, surface) => count + surface.visiblePlacementCount,
      0,
    ),
    buttons,
    findings,
    publicIntegration: "after-refresh",
  };
}

function authorize(
  session: ButtonsPublicationSession,
): { ok: true } | { ok: false; review: ButtonsCommitReview } {
  const user = session?.user;
  if (!user?.id || !user.email || user.id.trim() !== user.id || user.email.trim() !== user.email) {
    return {
      ok: false,
      review: {
        ok: false,
        code: "UNAUTHENTICATED",
        message: "Sign in as an editor or developer before reviewing Studio buttons.",
      },
    };
  }
  if (!isEditor(user.role as "EDITOR" | "DEVELOPER" | null | undefined)) {
    return {
      ok: false,
      review: {
        ok: false,
        code: "FORBIDDEN",
        message: "This account cannot review Studio button publication. Nothing was written.",
      },
    };
  }
  return { ok: true };
}

async function readStoredSnapshot(): Promise<ButtonsCommitSnapshot> {
  const workspaceKey = HOMEPAGE_STUDIO_STATE_KEY;
  const epochKey = HOMEPAGE_CANONICAL_EPOCH_KEY;
  const rows = await prisma.$queryRaw<
    Array<{
      workspaceCount: number;
      draft: unknown;
      draftRevision: number | null;
      generation: number | null;
      epochCount: number;
      epoch: number | null;
    }>
  >`
    SELECT
      (SELECT COUNT(*)::int FROM public."HomepageStudioState" WHERE "key" = ${workspaceKey}) AS "workspaceCount",
      (SELECT "draftJson" FROM public."HomepageStudioState" WHERE "key" = ${workspaceKey}) AS "draft",
      (SELECT "draftRevision" FROM public."HomepageStudioState" WHERE "key" = ${workspaceKey}) AS "draftRevision",
      (SELECT "buttonPublicationGeneration" FROM public."HomepageStudioState" WHERE "key" = ${workspaceKey}) AS "generation",
      (SELECT COUNT(*)::int FROM public."HomepageCanonicalEpoch" WHERE "key" = ${epochKey}) AS "epochCount",
      (SELECT "epoch" FROM public."HomepageCanonicalEpoch" WHERE "key" = ${epochKey}) AS "epoch"
  `;
  const row = rows[0];
  if (!row) {
    return {
      workspaceCount: 0,
      draft: null,
      draftRevision: null,
      generation: null,
      epochCount: 0,
      epoch: null,
    };
  }
  return row;
}

function resolveReviewDependencies(dependencies: ReviewDependencies | undefined): Required<ReviewDependencies> {
  const live: Required<ReviewDependencies> = {
    enabled: isHomepageStudioButtonsPublishEnabled,
    readSession: async () => auth(),
    readSnapshot: readStoredSnapshot,
  };
  if (!dependencies || process.env.NODE_ENV === "production") return live;
  return {
    enabled: dependencies.enabled ?? live.enabled,
    readSession: dependencies.readSession ?? live.readSession,
    readSnapshot: dependencies.readSnapshot ?? live.readSnapshot,
  };
}

/**
 * Review the stored draft for an editor or developer.
 * The caller cannot supply the draft, the actor, or the counters.
 */
export async function runHomepageStudioButtonsReview(
  dependencies?: ReviewDependencies,
): Promise<ButtonsCommitReview> {
  const io = resolveReviewDependencies(dependencies);
  if (!io.enabled()) return disabledButtonsCommitReview();

  let session: ButtonsPublicationSession;
  try {
    session = await io.readSession();
  } catch {
    return {
      ok: false,
      code: "UNAUTHENTICATED",
      message: "Sign in as an editor or developer before reviewing Studio buttons.",
    };
  }
  const actor = authorize(session);
  if (!actor.ok) return actor.review;

  try {
    return projectButtonsCommitReview(await io.readSnapshot());
  } catch {
    return unavailable(
      "The saved button publication state could not be read. Button publication stays off.",
    );
  }
}

/**
 * Flag and shape gate in front of the authenticated publication boundary.
 * Dependencies are a test seam. Production ignores them, and the server
 * action never accepts them from the client.
 */
export async function runButtonsPublicationAdapter(
  request: unknown,
  dependencies?: ButtonsPublicationDependencies,
): Promise<ButtonsCommitOutcome> {
  const injected = process.env.NODE_ENV === "production" ? undefined : dependencies;
  const enabled = injected?.enabled?.() ?? isHomepageStudioButtonsPublishEnabled();
  if (!enabled) return disabledButtonsPublication();
  const rejected = rejectButtonsPublicationRequest(request);
  if (rejected) return rejected;
  const counters = buttonsCommitRequest(request);
  if (!counters) {
    return {
      ok: false,
      code: "INVALID_REQUEST",
      message: "The publication request must be an object. Nothing was written.",
    };
  }
  return publishHomepageStudioButtons(counters, injected);
}
