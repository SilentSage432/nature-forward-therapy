import { CanvasDesignWorkspace } from "@/components/admin/studio/CanvasDesignWorkspace";
import {
  ensureHomepageStudioDraftAction,
  loadHomepageStudioDraftAction,
  saveHomepageStudioDraftAction,
} from "@/lib/actions/homepage-studio";
import { requireHomepageStudioCanvasAccess } from "@/lib/homepage-studio/canvas-access";
import { loadHomepageStudioCanvasInitial } from "@/lib/homepage-studio/canvas-load";

export const dynamic = "force-dynamic";

/**
 * NFT-STUDIO-009-H5 — parallel canvas-first Design workspace.
 *
 * INACTIVE BY DEFAULT: `requireHomepageStudioCanvasAccess` returns 404 unless
 * `HOMEPAGE_STUDIO_PRIVATE_PREVIEW=1`, and it runs before anything else
 * (no DB access, no auth detail). The existing `/admin/studio/design` route is
 * untouched and remains the production Design workspace.
 *
 * Read-only load: visiting this page never creates H3 rows and never writes
 * the public CMS or SiteDesign.
 */
export default async function StudioCanvasPage() {
  const actor = await requireHomepageStudioCanvasAccess("/admin/studio/canvas");
  const initialLoad = await loadHomepageStudioCanvasInitial(actor);

  return (
    <CanvasDesignWorkspace
      initialLoad={initialLoad}
      previewFrameSrc="/admin/studio/preview-frame/document"
      saveDraftAction={saveHomepageStudioDraftAction}
      loadDraftAction={loadHomepageStudioDraftAction}
      ensureDraftAction={ensureHomepageStudioDraftAction}
    />
  );
}
