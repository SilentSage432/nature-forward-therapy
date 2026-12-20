import { Prisma } from "@prisma/client";
import { writeAuditLogTx } from "@/lib/audit";
import { projectLegacyPublicLinks } from "@/lib/legacy-link-projection";
import {
  HomepageCanonicalEpochError,
  acquireHomepageCanonicalEpochLock,
  type HomepageCmsTx,
} from "@/lib/homepage-studio/canonical-epoch";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentByVersion,
  parseHomepageStudioDocumentV2,
  readHomepageStudioSchemaVersion,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import { fingerprintHomepageStudioContent } from "@/lib/homepage-studio/fingerprint";
import { parseHomepageStudioDocument } from "@/lib/homepage-studio/schema";
import { prisma } from "@/lib/prisma";
import {
  HOMEPAGE_STUDIO_STATE_KEY,
  type StudioActor,
} from "@/lib/homepage-studio/types";

/**
 * Explicit Homepage Studio draft upgrade, version 1 to version 2
 * (NFT-STUDIO-009-H5.6-F).
 *
 * Callers must already have decided to upgrade. Ensure, load, save, reset,
 * preview, and the public site do not call it. The canvas reaches it only
 * through the Enable custom buttons server action, after the operator reviews
 * the profile links.
 *
 * Version 2 reset is not implemented (NFT-STUDIO-009-H5.6-G). Content and
 * design have a live source. Draft links do not: projecting the profile
 * columns again would discard draft link edits, and the link tables are not
 * a draft source. Reset refuses a version 2 draft and leaves it unchanged.
 *
 * Freshness: the transaction takes the Studio advisory lock, then the epoch
 * row, then the profile row. The caller also passes the profile URL strings
 * they reviewed. A difference aborts the upgrade. updatedAt is not the check.
 */

const UPGRADE_AUDIT_ACTION = "UPGRADE_HOMEPAGE_STUDIO_DRAFT";

export type UpgradeHomepageStudioDraftInput = {
  actor: StudioActor | null | undefined;
  expectedDraftRevision: number;
  /** Version 1 content fingerprint of the draft the operator reviewed. */
  expectedDraftFingerprint: string;
  /** Exact PractitionerProfile.headwayUrl the operator reviewed. */
  expectedHeadwayUrl: string;
  /** Exact PractitionerProfile.psychologyTodayUrl the operator reviewed. */
  expectedPsychologyTodayUrl: string;
};

export type UpgradeHomepageStudioDraftSuccess = {
  ok: true;
  data: {
    document: HomepageStudioDocumentV2;
    draftRevision: number;
    previousDraftRevision: number;
    draftFingerprint: string;
    headway: "projected" | "absent" | "invalid";
  };
  message: string;
};

export type UpgradeHomepageStudioDraftFailureCode =
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "STALE_FINGERPRINT"
  | "STALE_CANONICAL_SOURCE"
  | "ALREADY_UPGRADED"
  | "INVALID_DRAFT"
  | "PSYCHOLOGY_TODAY_REQUIRED"
  | "PSYCHOLOGY_TODAY_INVALID"
  | "PROJECTION_REJECTED"
  | "EPOCH_UNAVAILABLE"
  | "CMS_UNAVAILABLE"
  | "TABLES_MISSING"
  | "ERROR";

export type UpgradeHomepageStudioDraftFailure = {
  ok: false;
  code: UpgradeHomepageStudioDraftFailureCode;
  message: string;
  issues?: string[];
  expectedDraftRevision?: number;
  actualDraftRevision?: number;
};

export type UpgradeHomepageStudioDraftResult =
  | UpgradeHomepageStudioDraftSuccess
  | UpgradeHomepageStudioDraftFailure;

function requireActor(actor: StudioActor | null | undefined): actor is StudioActor {
  return Boolean(actor?.id && actor.email);
}

function isMissingRelationError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = "code" in error ? String((error as { code?: unknown }).code) : "";
  if (code === "P2021" || code === "42P01") return true;
  const message =
    "message" in error ? String((error as { message?: unknown }).message) : "";
  return /HomepageStudioState|HomepageCanonicalEpoch|PractitionerProfile|does not exist|relation .* does not exist/i.test(
    message,
  );
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

function isVersion2Draft(draftJson: unknown): boolean {
  if (!draftJson || typeof draftJson !== "object" || Array.isArray(draftJson)) {
    return false;
  }
  return (draftJson as { schemaVersion?: unknown }).schemaVersion === 2;
}

async function lockProfile(tx: HomepageCmsTx): Promise<{
  id: string;
  headwayUrl: string;
  psychologyTodayUrl: string;
} | null> {
  const profile = await tx.practitionerProfile.findFirst({
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!profile) return null;
  await tx.$executeRaw`
    SELECT 1 FROM "PractitionerProfile" WHERE "id" = ${profile.id} FOR UPDATE
  `;
  return tx.practitionerProfile.findUnique({
    where: { id: profile.id },
    select: { id: true, headwayUrl: true, psychologyTodayUrl: true },
  });
}

/**
 * Upgrade the singleton private draft from version 1 to version 2.
 * Does not write ExternalLink rows or profile columns.
 */
export async function upgradeHomepageStudioDraftToV2(
  input: UpgradeHomepageStudioDraftInput,
): Promise<UpgradeHomepageStudioDraftResult> {
  if (!requireActor(input.actor)) {
    return {
      ok: false,
      code: "UNAUTHORIZED",
      message: "Sign in as an editor or developer to upgrade a Homepage Studio draft.",
    };
  }
  if (!Number.isInteger(input.expectedDraftRevision) || input.expectedDraftRevision < 0) {
    return {
      ok: false,
      code: "CONFLICT",
      message: "Expected draft revision must be a whole number.",
    };
  }
  if (typeof input.expectedDraftFingerprint !== "string" || input.expectedDraftFingerprint.trim() === "") {
    return {
      ok: false,
      code: "STALE_FINGERPRINT",
      message: "Expected draft fingerprint is missing. The draft was not upgraded.",
    };
  }
  if (
    typeof input.expectedHeadwayUrl !== "string" ||
    typeof input.expectedPsychologyTodayUrl !== "string"
  ) {
    return {
      ok: false,
      code: "STALE_CANONICAL_SOURCE",
      message: "Expected profile links are missing. The draft was not upgraded.",
    };
  }

  const actor = input.actor;

  try {
    return await prisma.$transaction(
      async (tx) => {
        await acquireHomepageCanonicalEpochLock(tx);

        const profile = await lockProfile(tx);
        if (!profile) {
          return {
            ok: false as const,
            code: "CMS_UNAVAILABLE" as const,
            message: "Canonical practitioner profile was not found. The draft was not upgraded.",
          };
        }
        if (
          profile.headwayUrl !== input.expectedHeadwayUrl ||
          profile.psychologyTodayUrl !== input.expectedPsychologyTodayUrl
        ) {
          return {
            ok: false as const,
            code: "STALE_CANONICAL_SOURCE" as const,
            message:
              "The profile booking links changed after they were reviewed. The draft was not upgraded.",
          };
        }

        const current = await tx.homepageStudioState.findUnique({
          where: { key: HOMEPAGE_STUDIO_STATE_KEY },
        });
        if (!current) {
          return {
            ok: false as const,
            code: "NOT_FOUND" as const,
            message: "Homepage Studio workspace was not found. The draft was not upgraded.",
          };
        }
        if (isVersion2Draft(current.draftJson)) {
          return {
            ok: false as const,
            code: "ALREADY_UPGRADED" as const,
            message:
              "This Homepage Studio draft is already version 2. It was not changed.",
            actualDraftRevision: current.draftRevision,
          };
        }
        if (current.draftRevision !== input.expectedDraftRevision) {
          return {
            ok: false as const,
            code: "CONFLICT" as const,
            message:
              "Draft was updated elsewhere. Reload the saved draft before upgrading.",
            expectedDraftRevision: input.expectedDraftRevision,
            actualDraftRevision: current.draftRevision,
          };
        }

        const parsed = parseHomepageStudioDocument(current.draftJson);
        if (!parsed.ok) {
          return {
            ok: false as const,
            code: "INVALID_DRAFT" as const,
            message:
              "Stored Homepage Studio draft failed version 1 validation. It was not upgraded or overwritten.",
            issues: parsed.issues,
          };
        }

        const draftFingerprint = fingerprintHomepageStudioContent(parsed.document.content);
        if (draftFingerprint !== input.expectedDraftFingerprint) {
          return {
            ok: false as const,
            code: "STALE_FINGERPRINT" as const,
            message:
              "The saved draft content changed after it was reviewed. The draft was not upgraded.",
          };
        }

        const projected = projectLegacyPublicLinks({
          headwayUrl: profile.headwayUrl,
          psychologyTodayUrl: profile.psychologyTodayUrl,
        });
        if (!projected.ok) {
          return {
            ok: false as const,
            code: projected.code,
            message: projected.message,
          };
        }

        const candidate = {
          schemaVersion: 2 as const,
          content: parsed.document.content,
          design: parsed.document.design,
          links: {
            destinations: projected.destinations,
            placements: projected.placements,
          },
        };
        const upgraded = parseHomepageStudioDocumentV2(candidate);
        if (!upgraded.ok || upgraded.document.schemaVersion !== 2) {
          return {
            ok: false as const,
            code: "PROJECTION_REJECTED" as const,
            message: upgraded.ok
              ? "Version 2 validation did not return a version 2 document. Nothing was written."
              : upgraded.reason,
            issues: upgraded.ok ? undefined : upgraded.issues,
          };
        }

        const draftFingerprintV2 = fingerprintVersionedHomepageStudioDocument(upgraded.document);
        const nextRevision = current.draftRevision + 1;
        const updatedCount = await tx.homepageStudioState.updateMany({
          where: {
            key: HOMEPAGE_STUDIO_STATE_KEY,
            draftRevision: input.expectedDraftRevision,
          },
          data: {
            draftJson: asJson(upgraded.document),
            draftRevision: nextRevision,
            draftUpdatedAt: new Date(),
            draftUpdatedById: actor.id,
            draftUpdatedByEmail: actor.email,
          },
        });
        if (updatedCount.count !== 1) {
          return {
            ok: false as const,
            code: "CONFLICT" as const,
            message: "Draft was updated elsewhere. Reload the saved draft before upgrading.",
            expectedDraftRevision: input.expectedDraftRevision,
            actualDraftRevision: current.draftRevision,
          };
        }

        await writeAuditLogTx(tx, {
          actor,
          action: UPGRADE_AUDIT_ACTION,
          entity: "HomepageStudioState",
          entityId: HOMEPAGE_STUDIO_STATE_KEY,
          previousState: {
            schemaVersion: 1,
            draftRevision: current.draftRevision,
            draftFingerprint,
            draftJson: current.draftJson,
          },
          newState: {
            schemaVersion: 2,
            draftRevision: nextRevision,
            draftFingerprint: draftFingerprintV2,
            headway: projected.headway,
            draftJson: upgraded.document,
          },
        });

        return {
          ok: true as const,
          data: {
            document: upgraded.document,
            draftRevision: nextRevision,
            previousDraftRevision: current.draftRevision,
            draftFingerprint: draftFingerprintV2,
            headway: projected.headway,
          },
          message:
            "Homepage Studio draft upgraded to version 2. Live website and profile links are unchanged.",
        };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
  } catch (error) {
    if (error instanceof HomepageCanonicalEpochError) {
      return {
        ok: false,
        code: "EPOCH_UNAVAILABLE",
        message: error.message,
      };
    }
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message: "Homepage Studio tables are missing. The draft was not upgraded.",
      };
    }
    console.error("[homepage-studio-upgrade]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to upgrade Homepage Studio draft. Nothing was committed.",
    };
  }
}

export type ReviewHomepageStudioDraftResult =
  | {
      ok: true;
      status: "ready";
      draftRevision: number;
      draftFingerprint: string;
      headwayUrl: string;
      psychologyTodayUrl: string;
      headway: "projected" | "absent" | "invalid";
    }
  | {
      ok: true;
      status: "enabled";
      document: HomepageStudioDocumentV2;
      draftRevision: number;
      draftFingerprint: string;
    }
  | {
      ok: false;
      code: UpgradeHomepageStudioDraftFailureCode | "UNSUPPORTED_SCHEMA_VERSION";
      message: string;
      headwayUrl?: string;
      psychologyTodayUrl?: string;
      draftRevision?: number;
      draftFingerprint?: string;
    };

/**
 * Read the saved draft and the exact profile URL columns. Does not write.
 * The upgrade transaction compares these strings again before it commits.
 */
export async function reviewHomepageStudioDraftUpgrade(
  actor: StudioActor | null | undefined,
): Promise<ReviewHomepageStudioDraftResult> {
  if (!requireActor(actor)) {
    return {
      ok: false,
      code: "UNAUTHORIZED",
      message: "Sign in as an editor or developer to review booking links.",
    };
  }

  try {
    const profile = await prisma.practitionerProfile.findFirst({
      orderBy: { createdAt: "asc" },
      select: { headwayUrl: true, psychologyTodayUrl: true },
    });
    if (!profile) {
      return {
        ok: false,
        code: "CMS_UNAVAILABLE",
        message: "Canonical practitioner profile was not found.",
      };
    }
    const current = await prisma.homepageStudioState.findUnique({
      where: { key: HOMEPAGE_STUDIO_STATE_KEY },
    });
    if (!current) {
      return {
        ok: false,
        code: "NOT_FOUND",
        message: "Homepage Studio workspace was not found.",
      };
    }

    const version = readHomepageStudioSchemaVersion(current.draftJson);
    if (!version.ok) {
      const rawVersion =
        current.draftJson &&
        typeof current.draftJson === "object" &&
        !Array.isArray(current.draftJson) &&
        "schemaVersion" in current.draftJson
          ? (current.draftJson as { schemaVersion?: unknown }).schemaVersion
          : undefined;
      return {
        ok: false,
        code:
          rawVersion !== undefined && rawVersion !== 1 && rawVersion !== 2
            ? "UNSUPPORTED_SCHEMA_VERSION"
            : "INVALID_DRAFT",
        message: version.reason,
      };
    }

    if (version.schemaVersion === 2) {
      const parsed = parseHomepageStudioDocumentByVersion(current.draftJson);
      if (!parsed.ok || parsed.document.schemaVersion !== 2) {
        return {
          ok: false,
          code: "INVALID_DRAFT",
          message: parsed.ok
            ? "Stored draft did not open as an enabled custom-button draft."
            : parsed.reason,
        };
      }
      return {
        ok: true,
        status: "enabled",
        document: parsed.document,
        draftRevision: current.draftRevision,
        draftFingerprint: fingerprintVersionedHomepageStudioDocument(parsed.document),
      };
    }

    const parsed = parseHomepageStudioDocument(current.draftJson);
    if (!parsed.ok) {
      return {
        ok: false,
        code: "INVALID_DRAFT",
        message: "Stored Homepage Studio draft failed validation.",
      };
    }

    const headwayUrl = profile.headwayUrl;
    const psychologyTodayUrl = profile.psychologyTodayUrl;
    const draftFingerprint = fingerprintHomepageStudioContent(parsed.document.content);
    const projected = projectLegacyPublicLinks({ headwayUrl, psychologyTodayUrl });
    if (!projected.ok) {
      return {
        ok: false,
        code: projected.code,
        message: projected.message,
        headwayUrl,
        psychologyTodayUrl,
        draftRevision: current.draftRevision,
        draftFingerprint,
      };
    }

    return {
      ok: true,
      status: "ready",
      draftRevision: current.draftRevision,
      draftFingerprint,
      headwayUrl,
      psychologyTodayUrl,
      headway: projected.headway,
    };
  } catch (error) {
    if (isMissingRelationError(error)) {
      return {
        ok: false,
        code: "TABLES_MISSING",
        message: "Homepage Studio tables are missing.",
      };
    }
    console.error("[homepage-studio-upgrade-review]", error);
    return {
      ok: false,
      code: "ERROR",
      message: "Unable to review booking links.",
    };
  }
}
