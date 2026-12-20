/**
 * NFT-STUDIO-009-H5.6-S — private article-detail preview.
 * Buttons come from the open version 2 document. The public article page is untouched.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { HomepageStudioArticlePreview } from "@/components/admin/studio/HomepageStudioArticlePreview";
import { HomepageStudioPreviewRenderer } from "@/components/admin/studio/HomepageStudioPreviewRenderer";
import { CanvasButtonsTool } from "@/components/admin/studio/CanvasButtonsTool";
import { gateButtonsTool } from "@/lib/homepage-studio/buttons-tool";
import {
  canvasReducer,
  createInitialCanvasState,
  selectIsDirty,
} from "@/lib/homepage-studio/canvas-state";
import { interpretVersionedCanvasLoad } from "@/lib/homepage-studio/canvas-load";
import {
  fingerprintVersionedHomepageStudioDocument,
  parseHomepageStudioDocumentV2,
  type HomepageStudioDocumentV2,
} from "@/lib/homepage-studio/document-version";
import type { ExternalLinkDestinationInput, ExternalLinkPlacementInput } from "@/lib/external-links";
import { homepageStudioPreviewArticleLinks } from "@/lib/homepage-studio/preview-links";
import {
  HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
  HOMEPAGE_STUDIO_PREVIEW_SOURCE,
  parseHomepageStudioPreviewMessage,
} from "@/lib/homepage-studio/preview-protocol";
import { resolveHomepageStudioPreviewDocument } from "@/lib/homepage-studio/preview-precedence";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const root = path.resolve(__dirname, "..", "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function destination(
  overrides: Partial<ExternalLinkDestinationInput> = {},
): ExternalLinkDestinationInput {
  return {
    id: "portal",
    url: "https://portal.example/nicole",
    purpose: "resource",
    enabled: true,
    ...overrides,
  };
}

function placement(
  overrides: Partial<ExternalLinkPlacementInput> = {},
): ExternalLinkPlacementInput {
  return {
    id: "essay",
    linkId: "portal",
    surface: "article",
    label: "Read the essay",
    sortOrder: 0,
    visible: true,
    emphasis: "secondary",
    ...overrides,
  };
}

function version2(links: {
  destinations: ExternalLinkDestinationInput[];
  placements: ExternalLinkPlacementInput[];
}): HomepageStudioDocumentV2 {
  const base = structuredClone(sampleHomepageStudioDocument());
  base.content.profile.headshotPath = "/images/nicole.jpg";
  base.content.profile.aboutImageUrl = "/images/nicole.jpg";
  base.content.profile.specialtiesImageUrl = "/images/nicole.jpg";
  base.content.profile.contactImageUrl = "/images/nicole.jpg";
  base.content.profile.heroBackgroundUrl = "/images/hero/forest-1280.webp";
  base.content.profile.headwayUrl = "https://booking.example/from-profile";
  const parsed = parseHomepageStudioDocumentV2({
    schemaVersion: 2,
    content: base.content,
    design: base.design,
    links,
  });
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.issues?.join("\n"));
  if (!parsed.ok || parsed.document.schemaVersion !== 2) throw new Error("fixture");
  return parsed.document;
}

function markup(document: HomepageStudioDocumentV2): string {
  return renderToStaticMarkup(createElement(HomepageStudioArticlePreview, { document }));
}

describe("private article preview contract", () => {
  it("stays inside the editor frame and off the public article page", () => {
    assert.match(read("components/admin/studio/HomepageStudioPreviewFrameClient.tsx"), /HomepageStudioArticlePreview/);
    assert.match(read("app/admin/studio/preview-frame/document/page.tsx"), /requireHomepageStudioCanvasAccess/);
    for (const rel of [
      "app/articles/[slug]/page.tsx",
      "app/articles/page.tsx",
      "components/articles/ArticleHeadwayCta.tsx",
      "app/page.tsx",
    ]) {
      assert.equal(read(rel).includes("HomepageStudioArticlePreview"), false, rel);
      assert.equal(read(rel).includes("homepageStudioPreviewArticleLinks"), false, rel);
    }
    assert.match(read("components/articles/ArticleHeadwayCta.tsx"), /PublicBookingLinks/);
    assert.match(read("lib/legacy-link-projection.ts"), /Book a Consultation on Headway/);
    assert.equal(read("components/admin/studio/HomepageStudioArticlePreview.tsx").includes("ArticleHeadwayCta"), false);
    assert.equal(read("components/admin/studio/HomepageStudioArticlePreview.tsx").includes("@/lib/prisma"), false);
  });

  it("draws eligible article buttons and leaves the homepage picture alone", () => {
    const document = version2({
      destinations: [destination(), destination({ id: "quiet", url: "https://quiet.example/page", enabled: false })],
      placements: [
        placement({ id: "later", label: "Later", sortOrder: 2, emphasis: "primary" }),
        placement({ id: "first", label: "First", sortOrder: 0, emphasis: "secondary" }),
        placement({ id: "hidden", label: "Hidden essay", sortOrder: 1, visible: false }),
        placement({ id: "off", linkId: "quiet", label: "Off address", sortOrder: 3 }),
        placement({
          id: "hero-only",
          surface: "hero",
          label: "Hero only",
          sortOrder: 0,
          emphasis: "primary",
        }),
      ],
    });
    const article = homepageStudioPreviewArticleLinks(document);
    assert.equal(article.ok, true);
    if (!article.ok) return;
    assert.deepEqual(
      article.links.map((link) => link.label),
      ["First", "Later"],
    );
    assert.equal(article.links[1]?.emphasis, "primary");
    assert.equal(article.links[0]?.href, "https://portal.example/nicole");
    assert.equal(article.links.some((link) => link.href === "https://booking.example/from-profile"), false);

    const html = markup(document);
    assert.match(html, /Article preview/);
    assert.match(html, /Sample preview content/);
    assert.match(html, /Sample article/);
    assert.ok(html.indexOf("First") < html.indexOf("Later"));
    assert.doesNotMatch(html, /Hidden essay|Off address|Hero only/);
    assert.match(html, /data-surface="article"/);
    assert.match(html, /opens in a new tab/);

    const homepage = renderToStaticMarkup(
      createElement(HomepageStudioPreviewRenderer, { document }),
    );
    assert.match(homepage, /Hero only/);
    assert.doesNotMatch(homepage, /data-surface="article"/);
    assert.match(homepage, /not shown on the homepage/);
  });

  it("blocks a picture with more shown buttons than an article page allows", () => {
    const document = version2({
      destinations: [destination()],
      placements: [
        placement({ id: "one", label: "One" }),
        placement({ id: "two", label: "Two", sortOrder: 1 }),
      ],
    });
    const extra = structuredClone(document);
    extra.links.placements.push({
      ...extra.links.placements[0]!,
      id: "three",
      label: "Three",
      sortOrder: 2,
      visible: true,
    });
    const article = homepageStudioPreviewArticleLinks(extra);
    assert.deepEqual(article, { ok: false, reason: "over-cap" });
    assert.match(markup(extra), /Nothing was changed/);
    assert.equal(extra.links.placements.length, 3);
  });

  it("rejects an unsafe address and an unexpected preview message", () => {
    const base = structuredClone(sampleHomepageStudioDocument());
    const parsed = parseHomepageStudioDocumentV2({
      schemaVersion: 2,
      content: base.content,
      design: base.design,
      links: {
        destinations: [destination({ url: "javascript:alert(1)" })],
        placements: [placement()],
      },
    });
    assert.equal(parsed.ok, false);

    const parent = {};
    const view = {
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_VIEW",
      sequence: 2,
      view: "article",
    };
    const accepted = parseHomepageStudioPreviewMessage(view, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://studio.example",
      eventSource: parent as MessageEventSource,
      expectedSource: parent as MessageEventSource,
    });
    assert.equal(accepted.ok, true);
    if (accepted.ok) assert.equal(accepted.message.type, "HOMEPAGE_STUDIO_PREVIEW_SET_VIEW");

    const origin = parseHomepageStudioPreviewMessage(view, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://evil.example",
      eventSource: parent as MessageEventSource,
      expectedSource: parent as MessageEventSource,
    });
    assert.equal(origin.ok, false);

    const unknown = parseHomepageStudioPreviewMessage({ ...view, view: "public" });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.reason, "invalid-view");

    const stray = parseHomepageStudioPreviewMessage({ ...view, type: "HOMEPAGE_STUDIO_PREVIEW_SET_ARTICLE" });
    assert.equal(stray.ok, false);
    if (!stray.ok) assert.equal(stray.reason, "type");
  });
});

describe("article preview follows the working document", () => {
  it("keeps unsaved article text ahead of the saved draft and survives navigation", () => {
    const document = version2({
      destinations: [destination()],
      placements: [placement()],
    });
    let state = createInitialCanvasState(
      interpretVersionedCanvasLoad(
        {
          ok: true,
          data: {
            schemaVersion: 2,
            document,
            draftRevision: 3,
            publishedRevision: 0,
            baselineCanonicalEpoch: 1,
            baselineContentFingerprint: "baseline",
            draftFingerprint: fingerprintVersionedHomepageStudioDocument(document),
            draftUpdatedAt: null,
            draftUpdatedByEmail: null,
          },
        },
        { liveDocument: sampleHomepageStudioDocument(), liveError: null, drift: null },
      ),
    );
    state = canvasReducer(state, { type: "set-preview-view", view: "article" });
    assert.equal(state.previewView, "article");
    state = canvasReducer(state, {
      type: "edit-placement",
      edit: { kind: "label", placementId: "essay", label: "Visit the essay" },
    });
    assert.equal(selectIsDirty(state), true);
    assert.equal(state.previewView, "article");
    assert.equal(state.persisted?.document.schemaVersion, 2);
    const resolved = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: state.lastValidLocal,
      persistedDraftDocument: state.persisted?.document ?? null,
      canonicalLiveDocument: sampleHomepageStudioDocument(),
    });
    assert.equal(resolved.ok, true);
    if (!resolved.ok || resolved.document.schemaVersion !== 2) return;
    const links = homepageStudioPreviewArticleLinks(resolved.document);
    assert.equal(links.ok, true);
    if (links.ok) assert.equal(links.links[0]?.label, "Visit the essay");

    state = canvasReducer(state, { type: "select-section", sectionId: "hero", origin: "navigator" });
    assert.equal(state.previewView, "homepage");
    assert.equal(state.tool, "section");
    if (state.local?.schemaVersion !== 2) return;
    assert.equal(
      state.local.links.placements.find((item) => item.id === "essay")?.label,
      "Visit the essay",
    );
    state = canvasReducer(state, { type: "select-tool", tool: "buttons" });
    state = canvasReducer(state, { type: "set-preview-view", view: "article" });
    assert.equal(state.previewView, "article");
    assert.equal(selectIsDirty(state), true);
  });

  it("does not offer article preview on a version 1 draft", () => {
    const state = createInitialCanvasState(
      interpretVersionedCanvasLoad(
        { ok: false, code: "NOT_FOUND", message: "Create a private draft first." },
        { liveDocument: sampleHomepageStudioDocument(), liveError: null, drift: null },
      ),
    );
    const next = canvasReducer(state, { type: "set-preview-view", view: "article" });
    assert.equal(next.previewView, "homepage");
    const html = renderToStaticMarkup(
      createElement(CanvasButtonsTool, {
        document: sampleHomepageStudioDocument(),
        gate: gateButtonsTool({
          storageKind: "persisted",
          schemaVersion: 1,
          valid: true,
        }),
        onEdit: () => {},
        onPreviewViewChange: () => {},
      }),
    );
    assert.doesNotMatch(html, /show-article-preview/);
  });
});
