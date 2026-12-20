import { StudioHomepageEntry } from "@/components/admin/studio/StudioHomepageEntry";
import { StudioLoadError } from "@/components/admin/studio/StudioLoadError";
import { StudioPreviewFrame } from "@/components/admin/studio/StudioPreviewFrame";
import { StudioShellHeader } from "@/components/admin/studio/StudioShellHeader";
import { StudioStatusCards } from "@/components/admin/studio/StudioStatusCards";
import { isStudioHomepageNavEnabled } from "@/components/admin/studio/studio-navigation-gate";
import {
  loadStudioPreviewContent,
  loadStudioWorkspace,
  presentationForLivePreview,
} from "@/lib/site-design/studio-load";

export default async function StudioOverviewPage() {
  const homepageNavEnabled = isStudioHomepageNavEnabled();
  const workspaceResult = await loadStudioWorkspace();

  if (!workspaceResult.ok) {
    if (workspaceResult.code === "INVALID_DESIGN") {
      return (
        <div className="space-y-6">
          <StudioShellHeader
            title="Overview"
            description="Review the live presentation. Theme edits to colors, typography, and site-wide visual settings stay paused until the stored design documents are repaired."
            homepageNavEnabled={homepageNavEnabled}
          />
          <StudioHomepageEntry />
          <section
            role="alert"
            className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5"
          >
            <h2 className="font-heading text-lg font-semibold text-amber-200">
              Stored design needs attention
            </h2>
            <p className="mt-2 text-sm text-sage-light">
              {workspaceResult.message}
            </p>
            <p className="mt-3 text-xs text-sage-dark">
              Raw documents were preserved. Nothing was reset or published.
            </p>
          </section>
          <StudioStatusCards workspace={workspaceResult.data} />
        </div>
      );
    }

    return (
      <div className="space-y-6">
        <StudioLoadError
          message={workspaceResult.message}
          code={workspaceResult.code}
        />
        <StudioHomepageEntry />
      </div>
    );
  }

  const { content, banner } = await loadStudioPreviewContent();
  const { presentation, caption } = presentationForLivePreview(
    workspaceResult.data,
  );

  return (
    <div className="space-y-6">
      <StudioShellHeader
        title="Overview"
        description="Review the live presentation. Open Theme to edit colors, typography, and site-wide visual settings. Publish from Theme when those changes should reach the public site."
        homepageNavEnabled={homepageNavEnabled}
      />
      <StudioHomepageEntry />
      <StudioStatusCards workspace={workspaceResult.data} />
      <StudioPreviewFrame
        content={content}
        banner={banner}
        presentation={presentation}
        caption={caption}
      />
    </div>
  );
}
