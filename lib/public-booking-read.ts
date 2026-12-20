/**
 * Public button read for homepage and article pages (NFT-STUDIO-009-H6-J).
 *
 * One cached read serves every public surface. Homepage passes that same
 * result to Hero and Contact. Article pages use the same cache tag, so a
 * publication refresh covers both. A thrown reader becomes unavailable
 * and does not fall back to legacy profile URLs.
 */

import { cache } from "react";
import { unstable_cache } from "next/cache";
import {
  readPublishedButtons,
  unavailablePublishedButtons,
  type PublishedButtonsRead,
} from "@/lib/homepage-studio/published-buttons";
import { CACHE_TAGS, PUBLIC_REVALIDATE_SECONDS } from "@/lib/public-cache-shared";

export async function loadPublishedButtons(
  read: () => Promise<PublishedButtonsRead> = readPublishedButtons,
): Promise<PublishedButtonsRead> {
  try {
    return await read();
  } catch {
    return unavailablePublishedButtons("snapshot-unreadable");
  }
}

const getCachedPublishedButtons = unstable_cache(
  () => loadPublishedButtons(),
  ["published-buttons"],
  {
    revalidate: PUBLIC_REVALIDATE_SECONDS,
    tags: [CACHE_TAGS.publishedButtons],
  },
);

/** Request-scoped memo plus the shared data cache. */
export const getPublishedButtons = cache(async (): Promise<PublishedButtonsRead> => {
  return getCachedPublishedButtons();
});
