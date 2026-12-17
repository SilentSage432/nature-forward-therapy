import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { writeAuditLogTx } from "@/lib/audit";
import {
  HOMEPAGE_CANONICAL_EPOCH_KEY,
  HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY,
  HomepageCanonicalEpochError,
  acquireHomepageCanonicalEpochLock,
  type HomepageCmsTx,
} from "@/lib/homepage-studio/canonical-epoch";
import { CanonicalContentIncompatibleError } from "@/lib/homepage-studio/canonical-compat";
import {
  fingerprintHomepageStudioContent,
} from "@/lib/homepage-studio/fingerprint";
import {
  fingerprintLiveHomepageContent,
  loadLiveHomepageStudioContent,
  resolveDesignForStudioBaseline,
} from "@/lib/homepage-studio/live-content";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  parseHomepageStudioDocument,
  type HomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import { prisma } from "@/lib/prisma";
import {
  HOMEPAGE_STUDIO_STATE_KEY,
  type HomepageStudioStatus,
  type HomepageStudioWorkspace,
  type HomepageStudioWorkspaceInvalid,
  type StudioActor,
  type StudioOperationResult,
} from "@/lib/homepage-studio/types";

function toIso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code) : "";
  if (code === "P2021" || code === "42P01") return true;
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return /HomepageStudioState|HomepageCanonicalEpoch|does not exist|relation .* does not exist/i.test(
    message,
  );
}

function unauthorized(): StudioOperationResult<never> {
  return {
    ok: false,
    code: "UNAUTHORIZED",
    message: "Sign in as an editor or developer to manage Homepage Studio drafts.",
  };
}

function requireActor(actor: StudioActor | null | undefined): actor is StudioActor {
  return Boolean(actor?.id && actor.email);
}

function unsupportedContentResult(
  error: CanonicalContentIncompatibleError,
): StudioOperationResult<never> {
  return {
    ok: false,
    code: "UNSUPPORTED_CANONICAL_CONTENT",
    message: error.message,
    unsupported: error.unsupported,
    issues: error.issues.length > 0 ? error.issues : undefined,
  };
}

function mapWorkspaceRow(row: {
  draftJson: unknown;
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  draftUpdatedAt: Date | null;
  draftUpdatedByEmail: string | null;
  publishedAt: Date | null;
  publishedByEmail: string | null;
  lastPublishedDocumentJson: unknown;
}): StudioOperationResult<HomepageStudioWorkspace | HomepageStudioWorkspaceInvalid> {
  const parsed = parseHomepageStudioDocument(row.draftJson);
  if (!parsed.ok) {
    const invalid: HomepageStudioWorkspaceInvalid = {
      draftRevision: row.draftRevision,
      publishedRevision: row.publishedRevision,
      baselineCanonicalEpoch: row.baselineCanonicalEpoch,
      baselineContentFingerprint: row.baselineContentFingerprint,
      draftUpdatedAt: toIso(row.draftUpdatedAt),
      draftUpdatedByEmail: row.draftUpdatedByEmail,
      draftValid: false,
      issues: parsed.issues,
      rawDraftJson: row.draftJson,
    };
    return {
      ok: false,
      code: "INVALID_DRAFT",
      message:
        "Stored Homepage Studio draft failed validation. Raw draft was preserved; nothing was overwritten.",
      issues: parsed.issues,
      data: invalid,
    };
  }

  let lastPublishedDocument: HomepageStudioDocument | null = null;
  if (row.lastPublishedDocumentJson != null) {
    const lastParsed = parseHomepageStudioDocument(row.lastPublishedDocumentJson);
    if (lastParsed.ok) {
      lastPublishedDocument = lastParsed.document;
    }
  }

  const workspace: HomepageStudioWorkspace = {
    document: parsed.document,
    draftRevision: row.draftRevision,
    publishedRevision: row.publishedRevision,
    baselineCanonicalEpoch: row.baselineCanonicalEpoch,
    baselineContentFingerprint: row.baselineContentFingerprint,
    draftUpdatedAt: toIso(row.draftUpdatedAt),
    draftUpdatedByEmail: row.draftUpdatedByEmail,
    publishedAt: toIso(row.publishedAt),
    publishedByEmail: row.publishedByEmail,
    lastPublishedDocument,
    draftValid: true,
    designSourceAtBaseline: null,
  };

  return { ok: true, data: workspace };
}

async function lockStudioDomainRows(tx: HomepageCmsTx): Promise<void> {
  const profile = await tx.practitionerProfile.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (profile) {
    await tx.$executeRaw`
      SELECT 1 FROM "PractitionerProfile" WHERE "id" = ${profile.id} FOR UPDATE
    `;
  }

  const practice = await tx.practiceDetail.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (practice) {
    await tx.$executeRaw`
      SELECT 1 FROM "PracticeDetail" WHERE "id" = ${practice.id} FOR UPDATE
    `;
  }
}

/**
 * Build a fresh baseline document from live CMS + SiteDesign draft rule.
 * Caller must already hold Studio lock order (advisory → epoch → domain).
 */
async function buildBaselineDocument(tx: HomepageCmsTx): Promise<{
  document: HomepageStudioDocument;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  designSource: NonNullable<HomepageStudioWorkspace["designSourceAtBaseline"]>;
}> {
  const epoch = await acquireHomepageCanonicalEpochLock(tx);
  await lockStudioDomainRows(tx);

  const { content, fingerprint } = await fingerprintLiveHomepageContent(tx);
  const { design, source } = await resolveDesignForStudioBaseline(tx);

  return {
    document: {
      schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION,
      content,
      design,
    },
    baselineCanonicalEpoch: epoch.epoch,
    baselineContentFingerprint: fingerprint,
    designSource: source,
  };
}

/**
 * Ensure a singleton Homepage Studio private draft workspace exists.
 * Never overwrites an existing draft (valid or invalid).
 */
export async function ensureHomepageStudioWorkspace(
  actor: StudioActor | null | undefined,
): Promise<
  StudioOperationResult<HomepageStudioWorkspace | HomepageStudioWorkspaceInvalid>
> {
  if (!requireActor(actor)) return unauthorized();

  try {
    const existing = await prisma.homepageStudioState.findUnique({
      where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    });
    if (existing) {
      return mapWorkspaceRow(existing);
    }

    const created = await prisma.$transaction(async (tx) => {
      // Serialize concurrent first-time initialization.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY})`;

      const raced = await tx.homepageStudioState.findUnique({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      if (raced) {
        return { kind: "existing" as const, row: raced };
      }

      const baseline = await buildBaselineDocument(tx);
      const id = randomUUID();
      const row = await tx.homepageStudioState.create({
        data: {
          id,
          key: HOMEPAGE_STUDIO_STATE_KEY,
          draftJson: asJson(baseline.document),
          draftRevision: 0,
          publishedRevision: 0,
          baselineCanonicalEpoch: baseline.baselineCanonicalEpoch,
          baselineContentFingerprint: baseline.baselineContentFingerprint,
          draftUpdatedAt: new Date(),
          draftUpdatedById: actor.id,
          draftUpdatedByEmail: actor.email,
        },
      });

      await writeAuditLogTx(tx, {
        actor,
        action: "ENSURE_HOMEPAGE_STUDIO_DRAFT",
        entity: "HomepageStudioState",
        entityId: HOMEPAGE_STUDIO_STATE_KEY,
        previousState: null,
        newState: {
          draftRevision: 0,
          baselineCanonicalEpoch: baseline.baselineCanonicalEpoch,
          baselineContentFingerprint: baseline.baselineContentFingerprint,
          designSource: baseline.designSource,
        },
      });

      return {
        kind: "created" as const,
        row,
        designSource: baseline.designSource,
      };
    });

    const mapped = mapWorkspaceRow(created.row);
    if (
      mapped.ok &&
      created.kind === "created" &&
      mapped.data.draftValid === true
    ) {
      return {
        ok: true,
        data: {
          ...mapped.data,
          designSourceAtBaseline: created.designSource,
        },
        message: "Homepage Studio private draft workspace initialized.",
      };
    }
    return mapped;
  } catch (error) {
    if (error instanceof HomepageCanonicalEpochError) {
      return {
        ok: false,
        code: "EPOCH_UNAVAILABLE",
        message: error.message,
      };
    }
    if (error instanceof CanonicalContentIncompatibleError) {
      return unsupportedContentResult(error);
    }
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message:
          "Homepage Studio tables are missing. Apply H0 SQL before using the private draft service.",
      };
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const row = await prisma.homepageStudioState.findUnique({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      if (row) return mapWorkspaceRow(row);
    }
    if (error instanceof Error && error.message === "CMS_UNAVAILABLE") {
      return {
        ok: false,
        code: "CMS_UNAVAILABLE",
        message: "Canonical practitioner profile or practice details were not found.",
      };
    }
    console.error("[homepage-studio-ensure]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to ensure Homepage Studio workspace.",
    };
  }
}

/** Load persisted private draft without creating one. */
export async function loadHomepageStudioWorkspace(
  actor: StudioActor | null | undefined,
): Promise<
  StudioOperationResult<HomepageStudioWorkspace | HomepageStudioWorkspaceInvalid>
> {
  if (!requireActor(actor)) return unauthorized();

  try {
    const row = await prisma.homepageStudioState.findUnique({
      where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    });
    if (!row) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message:
          "Homepage Studio workspace does not exist yet. Call ensureHomepageStudioWorkspace first.",
      };
    }
    return mapWorkspaceRow(row);
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message:
          "Homepage Studio tables are missing. Apply H0 SQL before using the private draft service.",
      };
    }
    console.error("[homepage-studio-load]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to load Homepage Studio workspace.",
    };
  }
}

/**
 * Persist a private HomepageStudioDocument draft.
 * Does not refresh baseline epoch/fingerprint (external CMS drift remains detectable).
 * Does not mutate CMS tables or SiteDesign published/draft JSON.
 */
export async function saveHomepageStudioDraft(input: {
  actor: StudioActor | null | undefined;
  document: unknown;
  expectedDraftRevision: number;
}): Promise<
  StudioOperationResult<{
    document: HomepageStudioDocument;
    draftRevision: number;
    publishedRevision: number;
    baselineCanonicalEpoch: number;
    baselineContentFingerprint: string;
  }>
> {
  if (!requireActor(input.actor)) return unauthorized();

  const parsed = parseHomepageStudioDocument(input.document);
  if (!parsed.ok) {
    return {
      ok: false,
      code: "INVALID_DOCUMENT",
      message: parsed.reason,
      issues: parsed.issues,
    };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY})`;

      const current = await tx.homepageStudioState.findUnique({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      if (!current) {
        return {
          ok: false as const,
          code: "NOT_FOUND" as const,
          message: "Homepage Studio workspace was not found.",
        };
      }

      if (current.draftRevision !== input.expectedDraftRevision) {
        return {
          ok: false as const,
          code: "CONFLICT" as const,
          message:
            "Draft was updated elsewhere. Keep your local unsaved edits, reload the saved draft to compare, then save again.",
          expectedDraftRevision: input.expectedDraftRevision,
          actualDraftRevision: current.draftRevision,
        };
      }

      const nextRevision = current.draftRevision + 1;
      const updatedCount = await tx.homepageStudioState.updateMany({
        where: {
          key: HOMEPAGE_STUDIO_STATE_KEY,
          draftRevision: input.expectedDraftRevision,
        },
        data: {
          draftJson: asJson(parsed.document),
          draftRevision: nextRevision,
          draftUpdatedAt: new Date(),
          draftUpdatedById: input.actor!.id,
          draftUpdatedByEmail: input.actor!.email,
          // baselineCanonicalEpoch / baselineContentFingerprint intentionally unchanged
        },
      });

      if (updatedCount.count !== 1) {
        const raced = await tx.homepageStudioState.findUnique({
          where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        });
        return {
          ok: false as const,
          code: "CONFLICT" as const,
          message:
            "Draft was updated elsewhere. Keep your local unsaved edits, reload the saved draft to compare, then save again.",
          expectedDraftRevision: input.expectedDraftRevision,
          actualDraftRevision: raced?.draftRevision,
        };
      }

      await writeAuditLogTx(tx, {
        actor: input.actor!,
        action: "SAVE_HOMEPAGE_STUDIO_DRAFT",
        entity: "HomepageStudioState",
        entityId: HOMEPAGE_STUDIO_STATE_KEY,
        previousState: {
          draftRevision: current.draftRevision,
          draftJson: current.draftJson,
          baselineCanonicalEpoch: current.baselineCanonicalEpoch,
        },
        newState: {
          draftRevision: nextRevision,
          draftJson: parsed.document,
          baselineCanonicalEpoch: current.baselineCanonicalEpoch,
        },
      });

      return {
        ok: true as const,
        data: {
          document: parsed.document,
          draftRevision: nextRevision,
          publishedRevision: current.publishedRevision,
          baselineCanonicalEpoch: current.baselineCanonicalEpoch,
          baselineContentFingerprint: current.baselineContentFingerprint,
        },
      };
    });

    if (!result.ok) {
      return result;
    }

    return {
      ok: true,
      data: result.data,
      message: "Homepage Studio private draft saved. Live website unchanged.",
    };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message:
          "Homepage Studio tables are missing. Apply H0 SQL before saving drafts.",
      };
    }
    console.error("[homepage-studio-save]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to save Homepage Studio draft.",
    };
  }
}

/**
 * Explicit reset of the persisted private draft from live CMS + design source rule.
 * Refreshes baseline epoch/fingerprint. Never mutates public CMS or published design.
 */
export async function resetHomepageStudioDraftFromLive(input: {
  actor: StudioActor | null | undefined;
  expectedDraftRevision: number;
  /** Must be true — documents explicit operator intent. */
  confirmExplicitIntent: boolean;
}): Promise<
  StudioOperationResult<{
    document: HomepageStudioDocument;
    draftRevision: number;
    baselineCanonicalEpoch: number;
    baselineContentFingerprint: string;
    designSource: NonNullable<HomepageStudioWorkspace["designSourceAtBaseline"]>;
  }>
> {
  if (!requireActor(input.actor)) return unauthorized();
  if (!input.confirmExplicitIntent) {
    return {
      ok: false,
      code: "ERROR",
      message:
        "Reset requires confirmExplicitIntent=true. Automatic merges are not supported.",
    };
  }

  try {
    const result = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY})`;

      const current = await tx.homepageStudioState.findUnique({
        where: { key: HOMEPAGE_STUDIO_STATE_KEY },
      });
      if (!current) {
        return {
          ok: false as const,
          code: "NOT_FOUND" as const,
          message: "Homepage Studio workspace was not found.",
        };
      }

      if (current.draftRevision !== input.expectedDraftRevision) {
        return {
          ok: false as const,
          code: "CONFLICT" as const,
          message:
            "Draft revision changed elsewhere. Reload before resetting to live.",
          expectedDraftRevision: input.expectedDraftRevision,
          actualDraftRevision: current.draftRevision,
        };
      }

      const baseline = await buildBaselineDocument(tx);
      const nextRevision = current.draftRevision + 1;

      const updatedCount = await tx.homepageStudioState.updateMany({
        where: {
          key: HOMEPAGE_STUDIO_STATE_KEY,
          draftRevision: input.expectedDraftRevision,
        },
        data: {
          draftJson: asJson(baseline.document),
          draftRevision: nextRevision,
          baselineCanonicalEpoch: baseline.baselineCanonicalEpoch,
          baselineContentFingerprint: baseline.baselineContentFingerprint,
          draftUpdatedAt: new Date(),
          draftUpdatedById: input.actor!.id,
          draftUpdatedByEmail: input.actor!.email,
        },
      });

      if (updatedCount.count !== 1) {
        const raced = await tx.homepageStudioState.findUnique({
          where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        });
        return {
          ok: false as const,
          code: "CONFLICT" as const,
          message:
            "Draft revision changed elsewhere. Reload before resetting to live.",
          expectedDraftRevision: input.expectedDraftRevision,
          actualDraftRevision: raced?.draftRevision,
        };
      }

      await writeAuditLogTx(tx, {
        actor: input.actor!,
        action: "RESET_HOMEPAGE_STUDIO_DRAFT",
        entity: "HomepageStudioState",
        entityId: HOMEPAGE_STUDIO_STATE_KEY,
        previousState: {
          draftRevision: current.draftRevision,
          draftJson: current.draftJson,
          baselineCanonicalEpoch: current.baselineCanonicalEpoch,
          baselineContentFingerprint: current.baselineContentFingerprint,
        },
        newState: {
          draftRevision: nextRevision,
          draftJson: baseline.document,
          baselineCanonicalEpoch: baseline.baselineCanonicalEpoch,
          baselineContentFingerprint: baseline.baselineContentFingerprint,
          designSource: baseline.designSource,
        },
      });

      return {
        ok: true as const,
        data: {
          document: baseline.document,
          draftRevision: nextRevision,
          baselineCanonicalEpoch: baseline.baselineCanonicalEpoch,
          baselineContentFingerprint: baseline.baselineContentFingerprint,
          designSource: baseline.designSource,
        },
      };
    });

    if (!result.ok) return result;

    return {
      ok: true,
      data: result.data,
      message:
        "Private draft reset from live content. Public website unchanged. Historical restore is a separate future operation.",
    };
  } catch (error) {
    if (error instanceof HomepageCanonicalEpochError) {
      return {
        ok: false,
        code: "EPOCH_UNAVAILABLE",
        message: error.message,
      };
    }
    if (error instanceof CanonicalContentIncompatibleError) {
      return unsupportedContentResult(error);
    }
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message:
          "Homepage Studio tables are missing. Apply H0 SQL before resetting drafts.",
      };
    }
    if (error instanceof Error && error.message === "CMS_UNAVAILABLE") {
      return {
        ok: false,
        code: "CMS_UNAVAILABLE",
        message: "Canonical practitioner profile or practice details were not found.",
      };
    }
    console.error("[homepage-studio-reset]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to reset Homepage Studio draft.",
    };
  }
}

/**
 * Read draft status + live drift signals without mutating storage.
 * Fingerprint drift remains detectable even when epoch writes are inactive.
 */
export async function getHomepageStudioStatus(
  actor: StudioActor | null | undefined,
): Promise<StudioOperationResult<HomepageStudioStatus>> {
  if (!requireActor(actor)) return unauthorized();

  try {
    const row = await prisma.homepageStudioState.findUnique({
      where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    });
    if (!row) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: "Homepage Studio workspace does not exist yet.",
      };
    }

    const draftValid = parseHomepageStudioDocument(row.draftJson).ok;

    let liveCanonicalEpoch: number | null = null;
    let liveContentFingerprint: string | null = null;
    let liveContentIncompatibility: string | null = null;

    try {
      const epochRows = await prisma.$queryRaw<Array<{ epoch: number }>>`
        SELECT "epoch" FROM "HomepageCanonicalEpoch"
        WHERE "key" = ${HOMEPAGE_CANONICAL_EPOCH_KEY}
        LIMIT 1
      `;
      if (epochRows[0] && typeof epochRows[0].epoch === "number") {
        liveCanonicalEpoch = epochRows[0].epoch;
      }
    } catch {
      liveCanonicalEpoch = null;
    }

    try {
      const live = await prisma.$transaction(async (tx) => {
        return fingerprintLiveHomepageContent(tx);
      });
      liveContentFingerprint = live.fingerprint;
    } catch (error) {
      liveContentFingerprint = null;
      if (error instanceof CanonicalContentIncompatibleError) {
        liveContentIncompatibility = error.message;
      }
    }

    const contentFingerprintDrift =
      liveContentFingerprint != null &&
      liveContentFingerprint !== row.baselineContentFingerprint;
    const canonicalEpochDrift =
      liveCanonicalEpoch != null &&
      liveCanonicalEpoch !== row.baselineCanonicalEpoch;

    return {
      ok: true,
      data: {
        draftRevision: row.draftRevision,
        publishedRevision: row.publishedRevision,
        baselineCanonicalEpoch: row.baselineCanonicalEpoch,
        baselineContentFingerprint: row.baselineContentFingerprint,
        liveCanonicalEpoch,
        liveContentFingerprint,
        contentFingerprintDrift,
        canonicalEpochDrift,
        draftUpdatedAt: toIso(row.draftUpdatedAt),
        draftUpdatedByEmail: row.draftUpdatedByEmail,
        draftValid,
        hasCanonicalContentDrift: contentFingerprintDrift,
        liveContentIncompatibility,
      },
    };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message:
          "Homepage Studio tables are missing. Apply H0 SQL before reading draft status.",
      };
    }
    console.error("[homepage-studio-status]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to read Homepage Studio status.",
    };
  }
}

/** Pure helper re-export for tests comparing fingerprints without DB. */
export { fingerprintHomepageStudioContent, loadLiveHomepageStudioContent };
