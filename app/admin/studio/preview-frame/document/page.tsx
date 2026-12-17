import { HomepageStudioPreviewFrameClient } from "@/components/admin/studio/HomepageStudioPreviewFrameClient";
import { requireHomepageStudioCanvasAccess } from "@/lib/homepage-studio/canvas-access";

export const dynamic = "force-dynamic";

/**
 * NFT-STUDIO-009-H5 — authenticated iframe target for the canvas workspace.
 *
 * INACTIVE BY DEFAULT (404 unless `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1`).
 * Loads NO content server-side: documents arrive only through same-origin,
 * source-validated, sequenced postMessage from the authenticated parent.
 * There is nothing to disclose to an unauthenticated visitor, and the route
 * itself requires an Editor/Developer session.
 *
 * Distinct from `/admin/studio/preview-frame` (Design-only SET_DESIGN path),
 * which is unchanged.
 */
export default async function StudioDocumentPreviewFramePage() {
  await requireHomepageStudioCanvasAccess("/admin/studio/preview-frame/document");

  return (
    <div className="min-h-screen bg-forest">
      <HomepageStudioPreviewFrameClient />
    </div>
  );
}
