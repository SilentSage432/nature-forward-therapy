import type { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import {
  CanonicalContentIncompatibleError,
  findUnsupportedCanonicalValues,
} from "@/lib/homepage-studio/canonical-compat";
import type { CanonicalHomepageProjectionInput } from "@/lib/homepage-studio/fingerprint";
import {
  fingerprintHomepageStudioContent,
  projectHomepageStudioContent,
} from "@/lib/homepage-studio/fingerprint";
import type { HomepageStudioContent } from "@/lib/homepage-studio/schema";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";
import { parseSiteDesign } from "@/lib/site-design/schema";
import type { SiteDesign } from "@/lib/site-design/schema";
import { SITE_DESIGN_STATE_KEY } from "@/lib/site-design/types";
import type { StudioDesignSource } from "@/lib/homepage-studio/types";

type Tx = Prisma.TransactionClient;

function asStringArray(value: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(String);
}

function asProcessSteps(
  value: Prisma.JsonValue | null | undefined,
): Array<{ title: string; description: string }> {
  if (!Array.isArray(value)) return [];
  return value.map((step) => {
    const s = step as { title?: unknown; description?: unknown };
    return {
      title: String(s.title ?? ""),
      description: String(s.description ?? ""),
    };
  });
}

/**
 * Load supported canonical CMS rows into a HomepageStudioContent projection.
 * Throws CanonicalContentIncompatibleError (never writes) when the stored
 * content cannot be represented by Studio. Intended for use inside Studio transactions after domain locks.
 */
export async function loadLiveHomepageStudioContent(
  tx: Tx,
): Promise<HomepageStudioContent> {
  const [profile, specialties, focusTags, practice, insurances] =
    await Promise.all([
      tx.practitionerProfile.findFirst({ orderBy: { createdAt: "asc" } }),
      tx.specialty.findMany({ orderBy: { sortOrder: "asc" } }),
      tx.focusTag.findMany({ orderBy: { sortOrder: "asc" } }),
      tx.practiceDetail.findFirst({ orderBy: { createdAt: "asc" } }),
      tx.insurance.findMany({ orderBy: { sortOrder: "asc" } }),
    ]);

  if (!profile || !practice) {
    throw new Error("CMS_UNAVAILABLE");
  }

  const input: CanonicalHomepageProjectionInput = {
    profile,
    specialties,
    focusTags,
    practice: {
      id: practice.id,
      expertise: asStringArray(practice.expertise),
      paymentMethods: asStringArray(practice.paymentMethods),
      therapyTypes: asStringArray(practice.therapyTypes),
      processSteps: asProcessSteps(practice.processSteps),
      insurances: insurances.map((row) => row.name),
    },
  };

  // H5.4 (F2): name unsupported curated-list values explicitly instead of
  // surfacing a generic validation failure. Read-only: canonical rows untouched.
  const unsupported = findUnsupportedCanonicalValues(input.practice);
  if (unsupported.length > 0) {
    throw new CanonicalContentIncompatibleError({ unsupported });
  }

  try {
    return projectHomepageStudioContent(input);
  } catch (error) {
    if (error instanceof ZodError) {
      throw new CanonicalContentIncompatibleError({
        issues: error.issues.map(
          (issue) =>
            `${issue.path.length > 0 ? issue.path.join(".") : "(root)"}: ${issue.message}`,
        ),
      });
    }
    throw error;
  }
}

export async function fingerprintLiveHomepageContent(
  tx: Tx,
): Promise<{ content: HomepageStudioContent; fingerprint: string }> {
  const content = await loadLiveHomepageStudioContent(tx);
  return {
    content,
    fingerprint: fingerprintHomepageStudioContent(content),
  };
}

/**
 * Design source rule for Studio init / reset-to-live:
 * 1. Valid SiteDesignState.draftJson → site-design-draft
 * 2. Else valid SiteDesignState.publishedJson → site-design-published
 * 3. Else canonical forest-gold default → canonical-default
 *
 * Does NOT write back into SiteDesignState (no bidirectional mirror in H3).
 */
export async function resolveDesignForStudioBaseline(
  tx: Tx,
): Promise<{ design: SiteDesign; source: StudioDesignSource }> {
  const row = await tx.siteDesignState.findUnique({
    where: { key: SITE_DESIGN_STATE_KEY },
    select: { draftJson: true, publishedJson: true },
  });

  if (row) {
    const draftParsed = parseSiteDesign(row.draftJson);
    if (draftParsed.ok) {
      return { design: draftParsed.design, source: "site-design-draft" };
    }
    const publishedParsed = parseSiteDesign(row.publishedJson);
    if (publishedParsed.ok) {
      return {
        design: publishedParsed.design,
        source: "site-design-published",
      };
    }
  }

  return {
    design: cloneCanonicalSiteDesign(),
    source: "canonical-default",
  };
}
