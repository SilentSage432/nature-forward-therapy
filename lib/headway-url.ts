import { z } from "zod";

/**
 * Headway is optional on the production profile.
 * Blank and whitespace-only input normalize to "".
 * A nonempty value must be an absolute http(s) URL.
 * The database column stays a required string. Absence is "".
 */

export function normalizeOptionalHeadwayUrl(raw: unknown): string {
  if (raw == null) return "";
  const trimmed = String(raw).trim();
  if (!trimmed) return "";
  const parsed = z.string().url().safeParse(trimmed);
  if (!parsed.success) {
    throw new Error("Headway URL must be a valid http(s) URL.");
  }
  let protocol = "";
  try {
    protocol = new URL(parsed.data).protocol;
  } catch {
    throw new Error("Headway URL must be a valid http(s) URL.");
  }
  if (protocol !== "http:" && protocol !== "https:") {
    throw new Error("Headway URL must use http or https.");
  }
  return parsed.data;
}

/** Normalized http(s) Headway URL, or null when absent or invalid. */
export function configuredHeadwayUrl(
  value: string | null | undefined,
): string | null {
  try {
    const normalized = normalizeOptionalHeadwayUrl(value);
    return normalized.length > 0 ? normalized : null;
  } catch {
    return null;
  }
}

export const optionalHeadwayUrlSchema = z
  .union([z.string(), z.null()])
  .transform((value, ctx) => {
    try {
      return normalizeOptionalHeadwayUrl(value);
    } catch (error) {
      ctx.addIssue({
        code: "custom",
        message:
          error instanceof Error
            ? error.message
            : "Headway URL must be a valid http(s) URL.",
      });
      return z.NEVER;
    }
  });
