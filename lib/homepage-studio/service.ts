import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { writeAuditLogTx } from "@/lib/audit";
import {
  HOMEPAGE_CANONICAL_EPOCH_KEY,
  HOMEPAGE_STUDIO_ADVISORY_LOCK_KEY,
  HomepageCanonicalEpochError,
  acquireHomepageCanonicalEpochLock,
  acquireHomepageStudioAdvisoryLock,
  type HomepageCmsTx,
} from "@/lib/homepage-studio/canonical-epoch";
import { CanonicalContentIncompatibleError } from "@/lib/homepage-studio/canonical-compat";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentByVersion,
  parseHomepageStudioDocumentV2,
  readHomepageStudioSchemaVersion,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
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
  type VersionedDraftOperationResult,
  type VersionedHomepageStudioDraft,
} from "@/lib/homepage-studio/types";

const SAVE_V2_AUDIT_ACTION = "SAVE_HOMEPAGE_STUDIO_DRAFT_V2";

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

const VERSION_2_DRAFT_PROTECTED =
  "This Homepage Studio draft is version 2. The version 1 editor left it unchanged.";

function isVersion2Draft(draftJson: unknown): boolean {
  if (!draftJson || typeof draftJson !== "object" || Array.isArray(draftJson)) {
    return false;
  }
  return (draftJson as { schemaVersion?: unknown }).schemaVersion === 2;
}

function protectedVersion2Draft(row: {
  draftJson: unknown;
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  draftUpdatedAt: Date | null;
  draftUpdatedByEmail: string | null;
}): StudioOperationResult<never> {
  const invalid: HomepageStudioWorkspaceInvalid = {
    draftRevision: row.draftRevision,
    publishedRevision: row.publishedRevision,
    baselineCanonicalEpoch: row.baselineCanonicalEpoch,
    baselineContentFingerprint: row.baselineContentFingerprint,
    draftUpdatedAt: toIso(row.draftUpdatedAt),
    draftUpdatedByEmail: row.draftUpdatedByEmail,
    draftValid: false,
    rawDraftJson: row.draftJson,
  };
  return {
    ok: false,
    code: "DRAFT_UPGRADED",
    message: VERSION_2_DRAFT_PROTECTED,
    data: invalid,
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
  if (isVersion2Draft(row.draftJson)) {
    return protectedVersion2Draft(row);
  }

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
          // New workspaces have never published buttons. Saves do not write this.
          buttonPublicationGeneration: 0,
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

function preservedDraftData(row: {
  draftJson: unknown;
  draftRevision: number;
  publishedRevision: number;
  baselineCanonicalEpoch: number;
  baselineContentFingerprint: string;
  draftUpdatedAt: Date | null;
  draftUpdatedByEmail: string | null;
  issues?: string[];
}): HomepageStudioWorkspaceInvalid {
  return {
    draftRevision: row.draftRevision,
    publishedRevision: row.publishedRevision,
    baselineCanonicalEpoch: row.baselineCanonicalEpoch,
    baselineContentFingerprint: row.baselineContentFingerprint,
    draftUpdatedAt: toIso(row.draftUpdatedAt),
    draftUpdatedByEmail: row.draftUpdatedByEmail,
    draftValid: false,
    issues: row.issues,
    rawDraftJson: row.draftJson,
  };
}

/**
 * Load the stored draft as version 1 or version 2.
 * Does not upgrade, project links, or write. The version 1 workspace loader
 * still refuses version 2 so the canvas cannot receive it as a version 1 document.
 */
export async function loadVersionedHomepageStudioDraft(
  actor: StudioActor | null | undefined,
): Promise<VersionedDraftOperationResult<VersionedHomepageStudioDraft>> {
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

    const version = readHomepageStudioSchemaVersion(row.draftJson);
    if (!version.ok) {
      const unsupported = version.reason.includes("is not supported");
      return {
        ok: false,
        code: unsupported ? "UNSUPPORTED_SCHEMA_VERSION" : "INVALID_DRAFT",
        message: version.reason,
        data: preservedDraftData(row),
      };
    }

    const parsed = parseHomepageStudioDocumentByVersion(row.draftJson);
    if (!parsed.ok) {
      return {
        ok: false,
        code: "INVALID_DRAFT",
        message: parsed.reason,
        issues: parsed.issues,
        data: preservedDraftData({ ...row, issues: parsed.issues }),
      };
    }

    const draftFingerprint = fingerprintVersionedHomepageStudioDocument(parsed.document);
    const meta = {
      draftRevision: row.draftRevision,
      publishedRevision: row.publishedRevision,
      baselineCanonicalEpoch: row.baselineCanonicalEpoch,
      baselineContentFingerprint: row.baselineContentFingerprint,
      draftFingerprint,
      draftUpdatedAt: toIso(row.draftUpdatedAt),
      draftUpdatedByEmail: row.draftUpdatedByEmail,
    };

    if (parsed.document.schemaVersion === 1) {
      const contentFingerprint = fingerprintHomepageStudioContent(parsed.document.content);
      if (contentFingerprint !== draftFingerprint) {
        return {
          ok: false,
          code: "ERROR",
          message:
            "Version 1 draft fingerprint did not match the stored content fingerprint. Nothing was written.",
        };
      }
      return {
        ok: true,
        data: {
          schemaVersion: 1,
          document: parsed.document,
          ...meta,
        },
      };
    }

    return {
      ok: true,
      data: {
        schemaVersion: 2,
        document: parsed.document,
        ...meta,
      },
    };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message:
          "Homepage Studio tables are missing. Apply H0 SQL before using the private draft service.",
      };
    }
    console.error("[homepage-studio-load-versioned]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to load Homepage Studio draft.",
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

      if (isVersion2Draft(current.draftJson)) {
        return protectedVersion2Draft(current);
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
 * Persist a version 2 draft. Does not upgrade a version 1 draft, downgrade a
 * version 2 draft, write link tables, or change profile URLs.
 * The expected fingerprint is the version 2 hash of the stored draft.
 */
export async function saveVersionedHomepageStudioDraft(input: {
  actor: StudioActor | null | undefined;
  document: unknown;
  expectedDraftRevision: number;
  expectedDraftFingerprint: string;
}): Promise<
  VersionedDraftOperationResult<{
    schemaVersion: 2;
    document: HomepageStudioDocumentV2;
    draftRevision: number;
    draftFingerprint: string;
    publishedRevision: number;
    baselineCanonicalEpoch: number;
    baselineContentFingerprint: string;
  }>
> {
  if (!requireActor(input.actor)) return unauthorized();
  if (!Number.isInteger(input.expectedDraftRevision) || input.expectedDraftRevision < 0) {
    return {
      ok: false,
      code: "CONFLICT",
      message: "Expected draft revision must be a whole number.",
    };
  }

  const requested = parseHomepageStudioDocumentV2(input.document);
  if (!requested.ok || requested.document.schemaVersion !== 2) {
    const asVersion1 = parseHomepageStudioDocument(input.document);
    if (asVersion1.ok) {
      return {
        ok: false,
        code: "VERSION_MISMATCH",
        message: "Version 2 save accepts only a version 2 document. Nothing was written.",
        requestedSchemaVersion: 1,
      };
    }
    return {
      ok: false,
      code: "INVALID_DOCUMENT",
      message: requested.ok
        ? "Version 2 save did not accept this document. Nothing was written."
        : requested.reason,
      issues: requested.ok ? undefined : requested.issues,
    };
  }
  if (
    typeof input.expectedDraftFingerprint !== "string" ||
    input.expectedDraftFingerprint.trim() === ""
  ) {
    return {
      ok: false,
      code: "STALE_FINGERPRINT",
      message: "Expected draft fingerprint is missing. Nothing was written.",
    };
  }

  const actor = input.actor;
  const document = requested.document;

  try {
    const result = await prisma.$transaction(
      async (tx) => {
      await acquireHomepageStudioAdvisoryLock(tx);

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

      const storedVersion = readHomepageStudioSchemaVersion(current.draftJson);
      if (!storedVersion.ok) {
        return {
          ok: false as const,
          code: storedVersion.reason.includes("is not supported")
            ? ("UNSUPPORTED_SCHEMA_VERSION" as const)
            : ("INVALID_DRAFT" as const),
          message: storedVersion.reason,
          data: preservedDraftData(current),
        };
      }
      if (storedVersion.schemaVersion === 1) {
        return {
          ok: false as const,
          code: "VERSION_MISMATCH" as const,
          message:
            "The stored draft is version 1. Version 2 save does not upgrade it. Nothing was written.",
          storedSchemaVersion: 1 as const,
          requestedSchemaVersion: 2 as const,
        };
      }

      const stored = parseHomepageStudioDocumentV2(current.draftJson);
      if (!stored.ok || stored.document.schemaVersion !== 2) {
        return {
          ok: false as const,
          code: "INVALID_DRAFT" as const,
          message: stored.ok
            ? "Stored draft was not a version 2 document. Nothing was written."
            : stored.reason,
          issues: stored.ok ? undefined : stored.issues,
          data: preservedDraftData({
            ...current,
            issues: stored.ok ? undefined : stored.issues,
          }),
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

      const storedFingerprint = fingerprintVersionedHomepageStudioDocument(stored.document);
      if (storedFingerprint !== input.expectedDraftFingerprint) {
        return {
          ok: false as const,
          code: "STALE_FINGERPRINT" as const,
          message:
            "The saved draft changed after it was reviewed. Nothing was written.",
        };
      }

      const nextRevision = current.draftRevision + 1;
      const nextFingerprint = fingerprintVersionedHomepageStudioDocument(document);
      const updatedCount = await tx.homepageStudioState.updateMany({
        where: {
          key: HOMEPAGE_STUDIO_STATE_KEY,
          draftRevision: input.expectedDraftRevision,
        },
        data: {
          draftJson: asJson(document),
          draftRevision: nextRevision,
          draftUpdatedAt: new Date(),
          draftUpdatedById: actor.id,
          draftUpdatedByEmail: actor.email,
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
        actor,
        action: SAVE_V2_AUDIT_ACTION,
        entity: "HomepageStudioState",
        entityId: HOMEPAGE_STUDIO_STATE_KEY,
        previousState: {
          schemaVersion: 2,
          draftRevision: current.draftRevision,
          draftFingerprint: storedFingerprint,
          draftJson: current.draftJson,
        },
        newState: {
          schemaVersion: 2,
          draftRevision: nextRevision,
          draftFingerprint: nextFingerprint,
          draftJson: document,
        },
      });

      return {
        ok: true as const,
        data: {
          schemaVersion: 2 as const,
          document,
          draftRevision: nextRevision,
          draftFingerprint: nextFingerprint,
          publishedRevision: current.publishedRevision,
          baselineCanonicalEpoch: current.baselineCanonicalEpoch,
          baselineContentFingerprint: current.baselineContentFingerprint,
        },
      };
    },
      { timeout: 20_000, maxWait: 10_000 },
    );

    if (!result.ok) return result;

    return {
      ok: true,
      data: result.data,
      message: "Homepage Studio version 2 private draft saved. Live website unchanged.",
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
    console.error("[homepage-studio-save-v2]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to save Homepage Studio draft.",
    };
  }
}

/**
 * Explicit reset of a version 1 private draft from live CMS and design.
 * Refreshes baseline epoch and fingerprint. Does not mutate public CMS or published design.
 *
 * Version 2 is refused. Content and design have a live source. The draft's
 * links do not: projecting the profile columns again would discard link edits
 * that exist only in the document, and the link tables are not a draft source.
 * Reset leaves a version 2 draft unchanged.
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

      if (isVersion2Draft(current.draftJson)) {
        return protectedVersion2Draft(current);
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
