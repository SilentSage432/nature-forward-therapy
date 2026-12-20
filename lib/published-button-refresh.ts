/**
 * Post-commit public refresh (NFT-STUDIO-009-H6-J).
 *
 * Runs only after the publication boundary has already returned success.
 * It does not open a publication transaction, and a refresh failure does
 * not change the committed generation.
 */

import { revalidatePath, revalidateTag } from "next/cache";
import type { ButtonsPublicationBoundaryResult } from "@/lib/homepage-studio/buttons-publication";
import { CACHE_TAGS } from "@/lib/public-cache-shared";

export type PublishedButtonRefreshState = "requested" | "uncertain";

/** Fixed public caches for a committed button snapshot. Not a client allowlist. */
export const PUBLISHED_BUTTON_CACHE_TAG = CACHE_TAGS.publishedButtons;

export const PUBLISHED_BUTTON_CACHE_PATHS = [
  { path: "/", type: undefined },
  { path: "/articles/[slug]", type: "page" as const },
] as const;

export type PublishedButtonsActionResult =
  | (Extract<ButtonsPublicationBoundaryResult, { ok: true }> & {
      publicRefresh: PublishedButtonRefreshState;
    })
  | Exclude<ButtonsPublicationBoundaryResult, { ok: true }>;

/** Drop the button data cache and the cached homepage and article HTML. */
export function invalidatePublishedButtonCaches() {
  revalidateTag(PUBLISHED_BUTTON_CACHE_TAG, { expire: 0 });
  for (const target of PUBLISHED_BUTTON_CACHE_PATHS) {
    if (target.type) revalidatePath(target.path, target.type);
    else revalidatePath(target.path);
  }
}

export function refreshPublishedButtonCaches(
  invalidate: () => void = invalidatePublishedButtonCaches,
): PublishedButtonRefreshState {
  try {
    invalidate();
    return "requested";
  } catch {
    return "uncertain";
  }
}

/**
 * Attach the refresh state to a confirmed commit. Conflicts, unavailable
 * results, and unknown outcomes are returned unchanged and do not refresh.
 */
export function attachPublishedButtonRefresh(
  result: ButtonsPublicationBoundaryResult,
  refresh: () => PublishedButtonRefreshState = refreshPublishedButtonCaches,
): PublishedButtonsActionResult {
  if (!result.ok) return result;
  try {
    return { ...result, publicRefresh: refresh() };
  } catch {
    return { ...result, publicRefresh: "uncertain" };
  }
}
