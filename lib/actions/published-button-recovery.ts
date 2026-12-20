"use server";

/**
 * Authorized cache-only refresh (NFT-STUDIO-009-H6-L).
 *
 * No arguments. The session comes from Auth.js. The publication flag is
 * not consulted, because this action does not publish.
 */

import { auth } from "@/lib/auth";
import { recoverPublishedButtonCaches } from "@/lib/published-button-recovery";
import { refreshPublishedButtonCaches } from "@/lib/published-button-refresh";

export async function refreshPublishedButtonsCacheAction() {
  const session = await auth();
  return recoverPublishedButtonCaches(session, refreshPublishedButtonCaches);
}
