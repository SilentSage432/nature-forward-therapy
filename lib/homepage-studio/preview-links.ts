import { externalLinkActivation } from "@/lib/external-link-activation";
import { EXTERNAL_LINK_VISIBLE_CAPS } from "@/lib/external-links";
import type { HomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";

/**
 * Buttons for a private version 2 homepage preview.
 * The document's links are the only source. Profile URL columns are not read.
 * Article placements are omitted here; they stay on the document and are not
 * drawn on the homepage frame. Visible rows are not shortened to the cap —
 * a document over the cap never reaches this function, because the parser
 * rejects it.
 */

export type HomepageStudioPreviewSurface = "hero" | "contact" | "article";

export type HomepageStudioPreviewLink = {
  placementId: string;
  surface: HomepageStudioPreviewSurface;
  label: string;
  href: string;
  emphasis: "primary" | "secondary";
  target: "_blank";
  rel: "noopener noreferrer";
  screenReaderText: "opens in a new tab";
};

export function homepageStudioPreviewLinks(
  document: HomepageStudioDocumentV2,
  surface: "hero" | "contact",
): HomepageStudioPreviewLink[] {
  const destinations = new Map(
    document.links.destinations.map((destination) => [destination.id, destination]),
  );
  const links: HomepageStudioPreviewLink[] = [];
  for (const placement of document.links.placements) {
    if (placement.surface !== surface || !placement.visible) continue;
    const destination = destinations.get(placement.linkId);
    if (!destination?.enabled) continue;
    const activation = externalLinkActivation(placement.label);
    links.push({
      placementId: placement.id,
      surface,
      label: activation.visibleLabel,
      href: destination.url,
      emphasis: placement.emphasis === "primary" ? "primary" : "secondary",
      target: activation.target,
      rel: activation.rel,
      screenReaderText: activation.screenReaderText,
    });
  }
  return links;
}

/**
 * Eligible article-page buttons for the private article preview.
 * Hidden placements and Off addresses are omitted. More than the visible cap
 * blocks the preview instead of hiding a button. The document is not changed.
 */
export function homepageStudioPreviewArticleLinks(
  document: HomepageStudioDocumentV2,
):
  | { ok: true; links: HomepageStudioPreviewLink[] }
  | { ok: false; reason: "over-cap" } {
  const destinations = new Map(
    document.links.destinations.map((destination) => [destination.id, destination]),
  );
  const links = document.links.placements
    .filter((placement) => placement.surface === "article" && placement.visible)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .flatMap((placement) => {
      const destination = destinations.get(placement.linkId);
      if (!destination?.enabled) return [];
      const activation = externalLinkActivation(placement.label);
      const link: HomepageStudioPreviewLink = {
        placementId: placement.id,
        surface: "article",
        label: activation.visibleLabel,
        href: destination.url,
        emphasis: placement.emphasis === "primary" ? "primary" : "secondary",
        target: activation.target,
        rel: activation.rel,
        screenReaderText: activation.screenReaderText,
      };
      return [link];
    });
  if (links.length > EXTERNAL_LINK_VISIBLE_CAPS.article) {
    return { ok: false, reason: "over-cap" };
  }
  return { ok: true, links };
}

export function homepageStudioPreviewArticlePlacements(
  document: HomepageStudioDocumentV2,
): HomepageStudioDocumentV2["links"]["placements"] {
  return document.links.placements.filter((placement) => placement.surface === "article");
}
