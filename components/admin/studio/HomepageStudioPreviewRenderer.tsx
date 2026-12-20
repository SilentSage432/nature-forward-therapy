import { HomepageStudioPreviewV2Document } from "@/components/admin/studio/HomepageStudioPreviewV2Document";
import { HomePresentation } from "@/components/site/HomePresentation";
import type { HomepageStudioDocumentVersioned } from "@/lib/homepage-studio/document-version";
import { siteContentFromHomepageStudioDocument } from "@/lib/homepage-studio/document-to-site-content";
import type { HomepageStudioSectionId } from "@/lib/homepage-studio/sections";
import { generationZeroPublishedButtons } from "@/lib/public-booking-buttons";
import { presentationFromDesign } from "@/lib/site-design/presentation";

export type HomepageStudioPreviewRendererProps = {
  document: HomepageStudioDocumentVersioned;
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
  const content = siteContentFromHomepageStudioDocument({
    schemaVersion: 1,
    content: document.content,
    design: document.design,
  });
  const presentation = presentationFromDesign(
    document.design,
    "canonical-default",
    null,
  );

  return (
    <div
      data-homepage-studio-preview-renderer=""
      data-schema-version={document.schemaVersion}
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
      {document.schemaVersion === 2 ? (
        <HomepageStudioPreviewV2Document document={document} />
      ) : (
        <HomePresentation
          content={content}
          banner={null}
          presentation={presentation}
          publishedButtons={generationZeroPublishedButtons(content.profile)}
        />
      )}
    </div>
  );
}
