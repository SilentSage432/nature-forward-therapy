import { HomePresentation } from "@/components/site/HomePresentation";
import { siteContentFromHomepageStudioDocument } from "@/lib/homepage-studio/document-to-site-content";
import type { HomepageStudioDocument } from "@/lib/homepage-studio/schema";
import type { HomepageStudioSectionId } from "@/lib/homepage-studio/sections";
import { presentationFromDesign } from "@/lib/site-design/presentation";

export type HomepageStudioPreviewRendererProps = {
  document: HomepageStudioDocument;
  /** Highlight for selection affordance (outline only — no inspector). */
  selectedSectionId?: HomepageStudioSectionId | null;
  /**
   * When true, preview is interactive for section clicks.
   * Default false preserves read-only isolation similar to Design preview.
   */
  selectionEnabled?: boolean;
};

/**
 * Authenticated Studio-only renderer for a validated HomepageStudioDocument.
 * Reuses HomePresentation so public markup cannot drift.
 *
 * Must never be used from public routes.
 */
export function HomepageStudioPreviewRenderer({
  document,
  selectedSectionId = null,
  selectionEnabled = false,
}: HomepageStudioPreviewRendererProps) {
  const content = siteContentFromHomepageStudioDocument(document);
  const presentation = presentationFromDesign(
    document.design,
    "canonical-default",
    null,
  );

  return (
    <div
      data-homepage-studio-preview-renderer=""
      data-selection-enabled={selectionEnabled ? "true" : "false"}
      data-selected-section={selectedSectionId ?? ""}
    >
      {selectedSectionId ? (
        <style
          dangerouslySetInnerHTML={{
            __html: `#${selectedSectionId}{outline:2px solid rgba(251,191,36,0.85);outline-offset:6px;}`,
          }}
        />
      ) : null}
      <HomePresentation
        content={content}
        banner={null}
        presentation={presentation}
      />
    </div>
  );
}
