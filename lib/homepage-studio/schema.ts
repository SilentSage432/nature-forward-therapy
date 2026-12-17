import { z } from "zod";
import { homepageStudioProfileSchema } from "@/lib/profile-fields";
import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";
import {
  parseSiteDesign,
  siteDesignSchema,
  type SiteDesign,
} from "@/lib/site-design/schema";

/**
 * HomepageStudioDocument V1 — private unified draft shape (content + design).
 *
 * Published content authority remains CMS tables.
 * Published design authority remains SiteDesignState.publishedJson.
 * This document is draft/history payload only until a later publish tranche.
 */

export const HOMEPAGE_STUDIO_SCHEMA_VERSION = 1 as const;

const specialtyItemSchema = z
  .object({
    title: z.string().min(1).max(160),
    icon: z.string().min(1).max(64),
    description: z.string().min(1).max(2000),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .strict();

const focusTagItemSchema = z
  .object({
    label: z.string().min(1).max(120),
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .strict();

const processStepSchema = z
  .object({
    title: z.string().min(1).max(160),
    description: z.string().min(1).max(2000),
  })
  .strict();

const stringListItemSchema = z.string().min(1).max(200);

function allowlistedStringArray(
  options: readonly string[],
  label: string,
): z.ZodType<string[]> {
  const allowed = new Set(options);
  return z
    .array(z.string())
    .superRefine((values, ctx) => {
      for (let i = 0; i < values.length; i += 1) {
        const value = values[i];
        if (!allowed.has(value)) {
          ctx.addIssue({
            code: "custom",
            path: [i],
            message: `${label} value is not in the curated allowlist: ${value}`,
          });
        }
      }
    });
}

export const homepageStudioContentSchema = z
  .object({
    profile: homepageStudioProfileSchema,
    specialties: z.array(specialtyItemSchema).max(50),
    focusTags: z.array(focusTagItemSchema).max(50),
    practice: z
      .object({
        expertise: z.array(stringListItemSchema).max(100),
        therapyTypes: z.array(stringListItemSchema).max(100),
        processSteps: z.array(processStepSchema).max(20),
        paymentMethods: allowlistedStringArray(PAYMENT_OPTIONS, "paymentMethods"),
        insurances: allowlistedStringArray(INSURANCE_OPTIONS, "insurances"),
      })
      .strict(),
  })
  .strict();

export type HomepageStudioContent = z.infer<typeof homepageStudioContentSchema>;

export const homepageStudioDocumentSchema = z
  .object({
    schemaVersion: z.literal(HOMEPAGE_STUDIO_SCHEMA_VERSION),
    content: homepageStudioContentSchema,
    design: siteDesignSchema,
  })
  .strict();

export type HomepageStudioDocument = {
  schemaVersion: typeof HOMEPAGE_STUDIO_SCHEMA_VERSION;
  content: HomepageStudioContent;
  design: SiteDesign;
};

export type HomepageStudioParseSuccess = {
  ok: true;
  document: HomepageStudioDocument;
};

export type HomepageStudioParseFailure = {
  ok: false;
  reason: string;
  issues?: string[];
};

export type HomepageStudioParseResult =
  | HomepageStudioParseSuccess
  | HomepageStudioParseFailure;

function formatIssues(
  issues: z.ZodIssue[],
): string[] {
  return issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
    return `${path}: ${issue.message}`;
  });
}

/** Validate an unknown value as HomepageStudioDocument V1 without mutating storage. */
export function parseHomepageStudioDocument(
  value: unknown,
): HomepageStudioParseResult {
  // Validate design via the same parseSiteDesign path used by SiteDesign writers
  // so legacy typography.presetId normalization stays consistent.
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false,
      reason: "HomepageStudioDocument failed schema validation.",
      issues: ["(root): Expected object"],
    };
  }

  const root = value as Record<string, unknown>;
  const designParsed = parseSiteDesign(root.design);
  if (!designParsed.ok) {
    return {
      ok: false,
      reason: "HomepageStudioDocument design failed SiteDesign validation.",
      issues: designParsed.issues ?? [designParsed.reason],
    };
  }

  const candidate = {
    ...root,
    design: designParsed.design,
  };

  const parsed = homepageStudioDocumentSchema.safeParse(candidate);
  if (!parsed.success) {
    return {
      ok: false,
      reason: "HomepageStudioDocument failed schema validation.",
      issues: formatIssues(parsed.error.issues),
    };
  }

  return {
    ok: true,
    document: parsed.data as HomepageStudioDocument,
  };
}

export function parseHomepageStudioDocumentJson(
  raw: string | null | undefined,
): HomepageStudioParseResult {
  if (raw == null || raw.trim() === "") {
    return { ok: false, reason: "HomepageStudioDocument JSON is empty." };
  }

  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch {
    return { ok: false, reason: "HomepageStudioDocument JSON is malformed." };
  }

  return parseHomepageStudioDocument(value);
}
