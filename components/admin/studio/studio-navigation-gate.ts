/**
 * Server-side Homepage navigation gate (NFT-STUDIO-009-H7-F).
 *
 * Uses the same private-preview contract as the canvas route. Do not
 * import this module from a client component.
 */

import { isHomepageStudioPrivatePreviewEnabled } from "@/lib/homepage-studio/flags";

export function isStudioHomepageNavEnabled(): boolean {
  return isHomepageStudioPrivatePreviewEnabled();
}
