import { INSURANCE_OPTIONS, PAYMENT_OPTIONS } from "@/lib/cms-options";

/**
 * Canonical → Studio compatibility (NFT-STUDIO-009-H5.4, resolves H5.3 finding F2).
 *
 * OWNERSHIP
 * - The curated option lists (`INSURANCE_OPTIONS`, `PAYMENT_OPTIONS` in
 *   `lib/cms-options.ts`) own which insurance / payment names Homepage Studio
 *   can represent. This module only COMPARES canonical data to those lists.
 * - Canonical CMS rows own the stored values. Nothing here (or anywhere on the
 *   Studio draft path) writes, normalizes, drops, or "fixes" them.
 *
 * WHY THIS EXISTS
 * The legacy practice API accepts arbitrary insurance / payment strings, while
 * HomepageStudioDocument V1 deliberately allowlists them. Before H5.4 a
 * non-curated value made draft initialization fail with a generic ERROR that
 * named nothing. This module turns that into a precise, actionable, fail-closed
 * result that lists the exact unsupported values.
 *
 * NOT DONE ON PURPOSE (needs explicit architectural approval)
 * - Widening the document schema or the curated list.
 * - Rewriting / pruning canonical rows automatically.
 * - Changing the legacy write path's validation.
 */

export type UnsupportedCanonicalField =
  | "practice.insurances"
  | "practice.paymentMethods";

export type UnsupportedCanonicalValue = {
  field: UnsupportedCanonicalField;
  /** Exact stored strings Studio cannot represent, in canonical order, de-duplicated. */
  values: string[];
  /** Curated options Studio does support for this field (read-only reference). */
  supportedOptions: string[];
};

const MAX_VALUES_IN_MESSAGE = 12;

const FIELD_LABEL: Record<UnsupportedCanonicalField, string> = {
  "practice.insurances": "insurance",
  "practice.paymentMethods": "payment method",
};

/** Pure: find stored values outside the curated Studio-supported lists. */
export function findUnsupportedCanonicalValues(practice: {
  insurances: readonly string[];
  paymentMethods: readonly string[];
}): UnsupportedCanonicalValue[] {
  const result: UnsupportedCanonicalValue[] = [];

  const check = (
    field: UnsupportedCanonicalField,
    stored: readonly string[],
    options: readonly string[],
  ) => {
    const allowed = new Set(options);
    const seen = new Set<string>();
    const values: string[] = [];
    for (const value of stored) {
      if (!allowed.has(value) && !seen.has(value)) {
        seen.add(value);
        values.push(value);
      }
    }
    if (values.length > 0) {
      result.push({ field, values, supportedOptions: [...options] });
    }
  };

  check("practice.insurances", practice.insurances, INSURANCE_OPTIONS);
  check("practice.paymentMethods", practice.paymentMethods, PAYMENT_OPTIONS);
  return result;
}

function quoteList(values: string[]): string {
  const shown = values.slice(0, MAX_VALUES_IN_MESSAGE).map((v) => JSON.stringify(v));
  const hidden = values.length - shown.length;
  return hidden > 0 ? `${shown.join(", ")} and ${hidden} more` : shown.join(", ");
}

/** Human-readable, value-naming explanation. Never includes anything but stored option names. */
export function describeUnsupportedCanonicalValues(
  unsupported: readonly UnsupportedCanonicalValue[],
): string {
  const parts = unsupported.map(
    (entry) =>
      `${FIELD_LABEL[entry.field]} option${entry.values.length === 1 ? "" : "s"} ${quoteList(entry.values)}`,
  );
  return (
    `Homepage Studio cannot start a draft because the live site stores ${parts.join(" and ")} ` +
    `that Studio does not support. Nothing was changed or removed from your live content. ` +
    `An operator must reconcile these values first (see the "Canonical content reconciliation" ` +
    `procedure in NFT-STUDIO-009-H5.4-REPORT.md).`
  );
}

/**
 * Thrown when canonical CMS content cannot be projected into
 * HomepageStudioContent. Thrown BEFORE any Studio write, so the surrounding
 * transaction (if any) leaves no draft row and no audit row behind.
 */
export class CanonicalContentIncompatibleError extends Error {
  readonly code = "UNSUPPORTED_CANONICAL_CONTENT" as const;
  readonly unsupported: UnsupportedCanonicalValue[];
  /** Other schema issues (path: message) when no curated-list cause was found. */
  readonly issues: string[];

  constructor(input: {
    unsupported?: UnsupportedCanonicalValue[];
    issues?: string[];
    message?: string;
  }) {
    const unsupported = input.unsupported ?? [];
    const issues = input.issues ?? [];
    super(
      input.message ??
        (unsupported.length > 0
          ? describeUnsupportedCanonicalValues(unsupported)
          : `Homepage Studio cannot represent the live site content: ${issues.slice(0, 5).join("; ") || "validation failed"}. Nothing was changed.`),
    );
    this.name = "CanonicalContentIncompatibleError";
    this.unsupported = unsupported;
    this.issues = issues;
  }
}
