import { SiteTheme } from "@/components/site/SiteTheme";
import { homepageStudioPreviewArticleLinks } from "@/lib/homepage-studio/preview-links";
import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import { presentationFromDesign } from "@/lib/site-design/presentation";

/**
 * Private picture of the shared article-page buttons.
 * The body is sample content. Buttons come only from the validated document.
 * This component is mounted inside the authenticated preview frame.
 */

const PRIMARY =
  "btn-gold inline-flex items-center justify-center rounded-lg px-5 py-3 font-heading text-sm font-semibold";
const SECONDARY =
  "btn-outline inline-flex items-center justify-center rounded-lg px-5 py-3 font-heading text-sm font-semibold";

export function HomepageStudioArticlePreview({
  document,
}: {
  document: HomepageStudioDocumentV2;
}) {
  const presentation = presentationFromDesign(document.design, "canonical-default", null);
  const themePreset = presentation.themePresetId ?? "forest-gold";
  const typography = presentation.typography ?? {
    fontFamilyId: "classic" as const,
    headingScaleId: "comfortable" as const,
    bodyScaleId: "comfortable" as const,
  };
  const articleLinks = homepageStudioPreviewArticleLinks(document);

  return (
    <SiteTheme
      preset={themePreset}
      fontFamilyId={typography.fontFamilyId}
      headingScaleId={typography.headingScaleId}
      bodyScaleId={typography.bodyScaleId}
    >
      <main className="bg-forest px-4 py-8 text-parchment sm:px-6">
        <article
          data-testid="article-preview"
          data-homepage-studio-article-preview=""
          className="mx-auto max-w-3xl"
        >
          <p className="text-xs font-semibold tracking-wide text-gold uppercase">
            Article preview
          </p>
          <p className="mt-2 text-sm text-sage-light" data-testid="article-preview-sample">
            Sample preview content. This is not a published article. The buttons
            below are the shared buttons used on every article detail page.
          </p>
          <h1 className="mt-8 font-heading text-3xl font-semibold text-parchment">
            Sample article
          </h1>
          <p className="mt-4 text-sm text-sage-light">By Sample author</p>
          <p className="mt-6 text-sm leading-relaxed text-sage-light">
            This short sample stands in for the article body. On the live site
            the note below comes after the full article. This preview does not
            load a real article, a cover image, or the public article address.
          </p>
          <aside className="mt-14 rounded-2xl border border-amber-500/30 bg-gradient-to-br from-amber-900/20 via-stone-900/50 to-forest-soft/80 p-6 sm:p-8">
            <h2 className="font-heading text-xl font-semibold text-gold">
              Feel aligned with this approach?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-sage-light sm:text-base">
              If these reflections resonate, you are welcome to book a
              consultation and explore whether we might work well together.
            </p>
            {articleLinks.ok ? (
              articleLinks.links.length === 0 ? (
                <p className="mt-6 text-sm text-sage-light" data-testid="article-preview-empty">
                  No buttons are shown on article pages.
                </p>
              ) : (
                <div className="mt-6 flex flex-wrap gap-3" data-homepage-studio-preview-links="">
                  {articleLinks.links.map((link) => (
                    <a
                      key={link.placementId}
                      href={link.href}
                      target={link.target}
                      rel={link.rel}
                      className={link.emphasis === "primary" ? PRIMARY : SECONDARY}
                      data-testid={`article-preview-link-${link.placementId}`}
                      data-homepage-studio-preview-link=""
                      data-placement-id={link.placementId}
                      data-surface={link.surface}
                      data-emphasis={link.emphasis}
                    >
                      {link.label}
                      <span className="sr-only"> {link.screenReaderText}</span>
                    </a>
                  ))}
                </div>
              )
            ) : (
              <p className="mt-6 text-sm text-amber-100" role="alert" data-testid="article-preview-blocked">
                Article preview is blocked because more buttons are shown than an
                article page allows. Nothing was changed.
              </p>
            )}
          </aside>
        </article>
      </main>
    </SiteTheme>
  );
}
