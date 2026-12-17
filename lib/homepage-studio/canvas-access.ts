import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { assertHomepageStudioPrivatePreviewMountReady } from "@/lib/homepage-studio/preview-activation";
import { resolveDesignActor } from "@/lib/site-design/actor";
import { isEditor } from "@/lib/rbac";

/**
 * Server gate for the flag-gated canvas workspace + document preview frame.
 *
 * Order matters:
 * 1. Feature flag OFF → 404. Nothing else runs (no DB, no auth detail leak).
 * 2. Not signed in / not Editor+ → redirect (same class as Design preview).
 *
 * Complements proxy + admin/studio layout checks — never trusts client role.
 */
export function requireHomepageStudioCanvasEnabled(): void {
  if (!assertHomepageStudioPrivatePreviewMountReady().ok) {
    notFound();
  }
}

export async function requireHomepageStudioCanvasAccess(
  callbackPath: string,
): Promise<{ id: string; email: string }> {
  requireHomepageStudioCanvasEnabled();

  const session = await auth();
  if (!session?.user) {
    redirect(`/login?callbackUrl=${encodeURIComponent(callbackPath)}`);
  }
  if (!isEditor(session.user.role)) {
    redirect("/admin");
  }
  const actor = resolveDesignActor(session);
  if (!actor) {
    redirect("/admin");
  }
  return actor;
}
