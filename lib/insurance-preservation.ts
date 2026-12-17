/**
 * Stored-list preservation (NFT-STUDIO-009-H5.5 insurance, H5.5.1 payments).
 *
 * Decides the next insurance or payment name list. Does not write the database.
 * Canonical writers stay in the Details action and the practice API, both
 * of which still go through `runHomepageCmsMutation`.
 *
 * A stored name is removed only when this decision can see an explicit
 * removal. A baseline that does not match the locked value is a conflict.
 * Names are compared exactly: no trim, no case-fold, no substitution.
 */

export const INSURANCE_STALE_MESSAGE =
  "The insurance list changed since this form was opened. Nothing was saved. Reload the page and try again.";

export const INSURANCE_MISSING_BASELINE_MESSAGE =
  "Refusing to replace insurance plans without the list this form loaded. Nothing was saved. Reload the page and try again.";

export const PAYMENT_STALE_MESSAGE =
  "The payment methods changed since this form was opened. Nothing was saved. Reload the page and try again.";

export const PAYMENT_MISSING_BASELINE_MESSAGE =
  "Refusing to replace payment methods without the list this form loaded. Nothing was saved. Reload the page and try again.";

export type InsurancePreservationCode =
  | "MISSING_BASELINE"
  | "STALE"
  | "UNCONFIRMED_REMOVAL"
  | "INVALID_NAME";

export class InsurancePreservationError extends Error {
  readonly code: InsurancePreservationCode;
  readonly names: string[];

  constructor(code: InsurancePreservationCode, message: string, names: string[] = []) {
    super(message);
    this.name = "InsurancePreservationError";
    this.code = code;
    this.names = names;
  }
}

export function sameInsuranceList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((name, index) => name === right[index]);
}

export function asExactStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) return null;
  return value;
}

/** Parse a JSON string array from a hidden form field. Invalid input is a missing baseline. */
export function parseInsuranceNameList(raw: unknown): string[] | null {
  if (typeof raw !== "string") return null;
  try {
    return asExactStringArray(JSON.parse(raw));
  } catch {
    return null;
  }
}

function quoteNames(names: readonly string[]): string {
  return names.map((name) => JSON.stringify(name)).join(", ");
}

type ListCopy = {
  stale: string;
  missingBaseline: string;
  blank: string;
  notStored: (name: string) => string;
  both: (name: string) => string;
  unconfirmed: (quoted: string) => string;
  reviewedMissing: string;
  unseen: (quoted: string) => string;
};

const INSURANCE_COPY: ListCopy = {
  stale: INSURANCE_STALE_MESSAGE,
  missingBaseline: INSURANCE_MISSING_BASELINE_MESSAGE,
  blank: "Insurance names cannot be blank. Nothing was saved.",
  notStored: (name) =>
    `Cannot remove ${JSON.stringify(name)} because it is not a stored plan. Nothing was saved.`,
  both: (name) =>
    `${JSON.stringify(name)} is both kept and marked for removal. Nothing was saved.`,
  unconfirmed: (quoted) =>
    `Refusing to remove stored insurance plans that this save did not explicitly remove: ${quoted}. Nothing was saved.`,
  reviewedMissing:
    "Refusing to save insurance plans because this form did not identify the plans it showed. Nothing was saved. Reload the page and try again.",
  unseen: (quoted) =>
    `This form did not show stored insurance plans that are outside the curated list: ${quoted}. Nothing was saved. Reload the page and try again.`,
};

const PAYMENT_COPY: ListCopy = {
  stale: PAYMENT_STALE_MESSAGE,
  missingBaseline: PAYMENT_MISSING_BASELINE_MESSAGE,
  blank: "Payment methods cannot be blank. Nothing was saved.",
  notStored: (name) =>
    `Cannot remove ${JSON.stringify(name)} because it is not a stored payment method. Nothing was saved.`,
  both: (name) =>
    `${JSON.stringify(name)} is both kept and marked for removal. Nothing was saved.`,
  unconfirmed: (quoted) =>
    `Refusing to remove stored payment methods that this save did not explicitly remove: ${quoted}. Nothing was saved.`,
  reviewedMissing:
    "Refusing to save payment methods because this form did not identify the methods it showed. Nothing was saved. Reload the page and try again.",
  unseen: (quoted) =>
    `This form did not show stored payment methods that are outside the curated list: ${quoted}. Nothing was saved. Reload the page and try again.`,
};

type ReplacementInput = {
  stored: readonly string[];
  expected: readonly string[] | null;
  requested: readonly string[];
  explicitRemovals: readonly string[];
};

type DetailsInput = {
  stored: readonly string[];
  curatedSelected: readonly string[];
  keptOutsideCurated: readonly string[];
  reviewedOutsideCurated: readonly string[] | null;
  curatedOptions: readonly string[];
};

/**
 * Accept a full replacement only when `expected` is exactly the locked stored
 * list and every dropped stored name is listed in `explicitRemovals`.
 * Returns `requested` unchanged (order and spelling preserved).
 */
function assertStoredNameList(copy: ListCopy, input: ReplacementInput): string[] {
  if (input.expected == null) {
    throw new InsurancePreservationError("MISSING_BASELINE", copy.missingBaseline);
  }
  if (!sameInsuranceList(input.stored, input.expected)) {
    throw new InsurancePreservationError("STALE", copy.stale, [...input.stored]);
  }

  if (input.requested.some((name) => name.trim().length === 0)) {
    throw new InsurancePreservationError("INVALID_NAME", copy.blank);
  }

  const requestedSet = new Set(input.requested);
  const removalSet = new Set(input.explicitRemovals);

  for (const name of input.explicitRemovals) {
    if (!input.stored.includes(name)) {
      throw new InsurancePreservationError("INVALID_NAME", copy.notStored(name), [name]);
    }
    if (requestedSet.has(name)) {
      throw new InsurancePreservationError("INVALID_NAME", copy.both(name), [name]);
    }
  }

  const unconfirmed = input.stored.filter((name) => !requestedSet.has(name) && !removalSet.has(name));
  if (unconfirmed.length > 0) {
    throw new InsurancePreservationError(
      "UNCONFIRMED_REMOVAL",
      copy.unconfirmed(quoteNames(unconfirmed)),
      unconfirmed,
    );
  }

  return [...input.requested];
}

/**
 * Curated names are the always-rendered checkboxes. Names outside that list
 * stay unless the form both showed them and the operator unchecked them.
 * A form that never rendered a stored name cannot delete it.
 */
function detailsCuratedSelection(
  copy: ListCopy,
  input: DetailsInput,
): { requested: string[]; explicitRemovals: string[] } {
  const curated = new Set(input.curatedOptions);
  const selected = new Set(input.curatedSelected.filter((name) => curated.has(name)));
  const kept = new Set(input.keptOutsideCurated);
  const reviewed = input.reviewedOutsideCurated;

  const outside = input.stored.filter((name) => !curated.has(name));
  if (reviewed == null) {
    throw new InsurancePreservationError("MISSING_BASELINE", copy.reviewedMissing);
  }
  const reviewedSet = new Set(reviewed);
  const unseen = outside.filter((name) => !reviewedSet.has(name));
  if (unseen.length > 0) {
    throw new InsurancePreservationError(
      "UNCONFIRMED_REMOVAL",
      copy.unseen(quoteNames(unseen)),
      unseen,
    );
  }

  const requested: string[] = [];
  const explicitRemovals: string[] = [];
  for (const name of input.stored) {
    if (curated.has(name)) {
      if (selected.has(name)) requested.push(name);
      else explicitRemovals.push(name);
    } else if (kept.has(name)) {
      requested.push(name);
    } else {
      explicitRemovals.push(name);
    }
  }
  for (const name of input.curatedOptions) {
    if (selected.has(name) && !input.stored.includes(name)) requested.push(name);
  }
  return { requested, explicitRemovals };
}

export function assertInsuranceReplacement(input: ReplacementInput): string[] {
  return assertStoredNameList(INSURANCE_COPY, input);
}

export function detailsInsuranceRequest(input: DetailsInput): {
  requested: string[];
  explicitRemovals: string[];
} {
  return detailsCuratedSelection(INSURANCE_COPY, input);
}

export function assertPaymentReplacement(input: ReplacementInput): string[] {
  return assertStoredNameList(PAYMENT_COPY, input);
}

export function detailsPaymentRequest(input: DetailsInput): {
  requested: string[];
  explicitRemovals: string[];
} {
  return detailsCuratedSelection(PAYMENT_COPY, input);
}
