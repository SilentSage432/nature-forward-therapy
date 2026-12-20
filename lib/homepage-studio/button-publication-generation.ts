/**
 * Buttons publication generation (NFT-STUDIO-009-H6-C).
 *
 * Reads the counter. It does not increment it, publish, or query a database.
 * A missing HomepageStudioState row is absence, not generation 0, and not
 * a successful publication.
 *
 * PostgreSQL stores the counter as INTEGER. 2147483647 is the largest
 * stored value. A future increment past that value must fail and roll
 * back; the value does not wrap.
 */

export const BUTTON_PUBLICATION_GENERATION_MAX = 2_147_483_647;

export type ButtonPublicationGenerationRead =
  | { status: "absent" }
  | { status: "present"; generation: number }
  | { status: "invalid"; reason: string };

export function readButtonPublicationGeneration(
  row: { buttonPublicationGeneration: number } | null | undefined,
): ButtonPublicationGenerationRead {
  if (row == null) return { status: "absent" };

  const generation = row.buttonPublicationGeneration;
  if (
    !Number.isSafeInteger(generation) ||
    generation < 0 ||
    generation > BUTTON_PUBLICATION_GENERATION_MAX
  ) {
    return {
      status: "invalid",
      reason:
        "Button publication generation must be a whole number from 0 through 2147483647. It was not treated as unpublished or as published.",
    };
  }

  return { status: "present", generation };
}
