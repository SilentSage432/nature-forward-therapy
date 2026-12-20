/**
 * Cache-only recovery for an already committed button snapshot
 * (NFT-STUDIO-009-H6-L).
 *
 * This does not publish, read a draft, or choose a generation.
 * The session is the server session. A caller cannot supply an actor,
 * a role, a cache tag, or a route.
 */

import type { Role } from "@prisma/client";
import { isEditor } from "@/lib/rbac";
import type { PublishedButtonRefreshState } from "@/lib/published-button-refresh";

export const PUBLISHED_BUTTON_REFRESH_REQUESTED =
  "Published button caches refreshed. Public visibility has not been independently confirmed.";

export const PUBLISHED_BUTTON_REFRESH_UNCERTAIN =
  "The published button refresh could not be confirmed. The committed publication was not changed. Do not publish again to retry the refresh.";

export const PUBLISHED_BUTTON_REFRESH_UNAUTHENTICATED =
  "Sign in before refreshing published button caches. Nothing was changed.";

export const PUBLISHED_BUTTON_REFRESH_FORBIDDEN =
  "This account cannot refresh published button caches. Nothing was changed.";

export type PublishedButtonRecoverySession = {
  user?: {
    id?: string | null;
    email?: string | null;
    role?: Role | string | null;
  } | null;
} | null;

export type PublishedButtonRecoveryResult =
  | { ok: true; code: "REQUESTED"; message: string }
  | { ok: false; code: "UNAUTHENTICATED" | "FORBIDDEN" | "UNCERTAIN"; message: string };

export function recoverPublishedButtonCaches(
  session: PublishedButtonRecoverySession,
  refresh: () => PublishedButtonRefreshState = () => "requested",
): PublishedButtonRecoveryResult {
  const user = session?.user;
  if (!user?.id || !user.email) {
    return { ok: false, code: "UNAUTHENTICATED", message: PUBLISHED_BUTTON_REFRESH_UNAUTHENTICATED };
  }
  if (!isEditor(user.role as Role | null | undefined)) {
    return { ok: false, code: "FORBIDDEN", message: PUBLISHED_BUTTON_REFRESH_FORBIDDEN };
  }
  try {
    if (refresh() === "uncertain") {
      return { ok: false, code: "UNCERTAIN", message: PUBLISHED_BUTTON_REFRESH_UNCERTAIN };
    }
  } catch {
    return { ok: false, code: "UNCERTAIN", message: PUBLISHED_BUTTON_REFRESH_UNCERTAIN };
  }
  return { ok: true, code: "REQUESTED", message: PUBLISHED_BUTTON_REFRESH_REQUESTED };
}
