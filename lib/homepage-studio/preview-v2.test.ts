/**
 * NFT-STUDIO-009-H5.6-H — private version 2 preview.
 * Markup tests render the preview component. A browser check focuses the anchors.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it } from "node:test";
import { HomepageStudioPreviewRenderer } from "@/components/admin/studio/HomepageStudioPreviewRenderer";
import type { ExternalLinkDestinationInput, ExternalLinkPlacementInput } from "@/lib/external-links";
import { parseHomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import { homepageStudioPreviewLinks } from "@/lib/homepage-studio/preview-links";
import {
  HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
  HOMEPAGE_STUDIO_PREVIEW_SOURCE,
  parseHomepageStudioPreviewMessage,
} from "@/lib/homepage-studio/preview-protocol";
import { resolveHomepageStudioPreviewDocument } from "@/lib/homepage-studio/preview-precedence";
import { parseHomepageStudioDocument } from "@/lib/homepage-studio/schema";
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
    id: "portal-hero",
    linkId: "portal",
    surface: "hero",
    label: "Open the portal",
    sortOrder: 0,
    visible: true,
    emphasis: "primary",
    ...overrides,
  };
}

function localDocument() {
  const document = structuredClone(sampleHomepageStudioDocument());
  document.content.profile.headshotPath = "/images/nicole.jpg";
  document.content.profile.aboutImageUrl = "/images/nicole.jpg";
  document.content.profile.specialtiesImageUrl = "/images/nicole.jpg";
  document.content.profile.contactImageUrl = "/images/nicole.jpg";
  document.content.profile.heroBackgroundUrl = "/images/hero/forest-1280.webp";
  document.content.profile.headwayUrl = "https://booking.example/from-profile";
  document.content.profile.psychologyTodayUrl =
    "https://www.psychologytoday.com/us/therapists/example";
  return document;
}

function version2(links: {
  destinations: ExternalLinkDestinationInput[];
  placements: ExternalLinkPlacementInput[];
}) {
  const base = localDocument();
  const parsed = parseHomepageStudioDocumentV2({
    schemaVersion: 2,
    content: base.content,
    design: base.design,
    links,
  });
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.issues?.join("\n"));
  if (!parsed.ok || parsed.document.schemaVersion !== 2) {
    throw new Error("expected a version 2 document");
  }
  return parsed.document;
}

function htmlFor(document: Parameters<typeof HomepageStudioPreviewRenderer>[0]["document"]) {
  return renderToStaticMarkup(
    createElement(HomepageStudioPreviewRenderer, { document }),
  );
}

function section(html: string, id: string): string {
  const start = html.indexOf(`id="${id}"`);
  assert.ok(start >= 0, id);
  const next = html.indexOf("<section", start + 8);
  return html.slice(start, next === -1 ? html.length : next);
}

const profileUrl = "https://booking.example/from-profile";
const portalUrl = "https://portal.example/nicole";

describe("private version 2 preview contract", () => {
  it("accepts version 1 and version 2 and rejects an unsupported version or unknown field", () => {
    const version1 = localDocument();
    const acceptedV1 = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 1,
      document: version1,
    });
    assert.equal(acceptedV1.ok, true);
    if (acceptedV1.ok && acceptedV1.message.type === "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT") {
      assert.equal(acceptedV1.message.document.schemaVersion, 1);
      assert.equal("links" in acceptedV1.message.document, false);
    }

    const document = version2({
      destinations: [destination()],
      placements: [placement()],
    });
    const acceptedV2 = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 2,
      document,
    });
    assert.equal(acceptedV2.ok, true);
    if (acceptedV2.ok && acceptedV2.message.type === "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT") {
      assert.equal(acceptedV2.message.document.schemaVersion, 2);
      if (acceptedV2.message.document.schemaVersion === 2) {
        assert.equal(acceptedV2.message.document.links.placements.length, 1);
      }
    }
    assert.equal(parseHomepageStudioDocument(document).ok, false);

    const unsupported = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 3,
      document: { ...version1, schemaVersion: 3 },
    });
    assert.equal(unsupported.ok, false);
    if (!unsupported.ok) assert.equal(unsupported.reason, "invalid-document");

    const unknown = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 4,
      document: { ...document, extra: true },
    });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.reason, "invalid-document");
  });

  it("does not upgrade a version 1 preview or fall back to profile columns for version 2", () => {
    const version1 = htmlFor(localDocument());
    assert.match(section(version1, "hero"), /Book via Headway/);
    assert.match(section(version1, "hero"), /View Psychology Today Profile/);
    assert.match(section(version1, "hero"), new RegExp(profileUrl.replaceAll(".", "\\.")));
    assert.doesNotMatch(version1, /data-homepage-studio-preview-link/);

    const empty = htmlFor(
      version2({ destinations: [], placements: [] }),
    );
    assert.equal(empty.includes("data-schema-version=\"2\""), true);
    assert.doesNotMatch(section(empty, "hero"), /Book via Headway/);
    assert.doesNotMatch(section(empty, "hero"), /View Psychology Today Profile/);
    assert.doesNotMatch(section(empty, "contact"), />Headway</);
    assert.doesNotMatch(section(empty, "contact"), />Psychology Today</);
    assert.equal(empty.includes(profileUrl), false);
    assert.equal(empty.includes("psychologytoday.com"), false);
  });

  it("renders hero and contact placements from the document and keeps article placements off the page", () => {
    const withClosed = version2({
      destinations: [
        destination(),
        destination({ id: "second", url: "https://second.example/nicole" }),
        destination({ id: "closed", url: "https://closed.example/nicole", enabled: false }),
      ],
      placements: [
        placement({
          id: "hero-later",
          linkId: "second",
          label: "Later",
          sortOrder: 1,
          emphasis: "secondary",
        }),
        placement({ id: "hero-first", label: "First", sortOrder: 0, emphasis: "primary" }),
        placement({
          id: "portal-contact",
          surface: "contact",
          label: "Contact portal",
          sortOrder: 0,
          emphasis: "secondary",
        }),
        placement({
          id: "hidden-hero",
          label: "Hidden portal",
          sortOrder: 2,
          visible: false,
          emphasis: "secondary",
        }),
        placement({
          id: "off-destination",
          linkId: "closed",
          label: "Closed portal",
          sortOrder: 3,
          emphasis: "secondary",
        }),
        placement({
          id: "essay",
          surface: "article",
          label: "Essay only",
          sortOrder: 0,
          emphasis: "primary",
        }),
      ],
    });
    assert.equal(
      withClosed.links.placements.some((item) => item.label === "Essay only"),
      true,
    );
    const html = htmlFor(withClosed);
    const hero = section(html, "hero");
    const contact = section(html, "contact");
    assert.ok(hero.indexOf("First") < hero.indexOf("Later"));
    assert.match(hero, /btn-gold[^"]*"[^>]*>First/);
    assert.match(hero, /btn-outline[^"]*"[^>]*>Later/);
    assert.match(hero, new RegExp(`href="${portalUrl}"`));
    assert.match(hero, /href="https:\/\/second\.example\/nicole"/);
    assert.doesNotMatch(hero, /Hidden portal/);
    assert.doesNotMatch(hero, /Closed portal/);
    assert.doesNotMatch(hero, /Book via Headway/);
    assert.match(contact, /Contact portal/);
    assert.match(contact, new RegExp(`href="${portalUrl}"`));
    assert.doesNotMatch(html, /Essay only/);
    assert.match(html, /Article buttons stay in this preview document/);
    assert.equal(html.includes(profileUrl), false);
    assert.equal(homepageStudioPreviewLinks(withClosed, "hero").length, 2);
  });

  it("rejects an invalid URL and a hero list over the visible cap without shortening it", () => {
    const invalid = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 1,
      document: {
        ...localDocument(),
        schemaVersion: 2,
        links: {
          destinations: [destination({ url: "javascript:alert(1)" })],
          placements: [placement()],
        },
      },
    });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.reason, "invalid-document");

    const tooMany = parseHomepageStudioDocumentV2({
      schemaVersion: 2,
      content: localDocument().content,
      design: localDocument().design,
      links: {
        destinations: [destination()],
        placements: [0, 1, 2, 3].map((order) =>
          placement({
            id: `hero-${order}`,
            label: `Button ${order}`,
            sortOrder: order,
            emphasis: order === 0 ? "primary" : "secondary",
          }),
        ),
      },
    });
    assert.equal(tooMany.ok, false);

    const three = version2({
      destinations: [destination()],
      placements: [0, 1, 2].map((order) =>
        placement({
          id: `hero-${order}`,
          label: `Button ${order}`,
          sortOrder: order,
          emphasis: order === 0 ? "primary" : "secondary",
        }),
      ),
    });
    const shown = homepageStudioPreviewLinks(three, "hero");
    assert.deepEqual(
      shown.map((link) => link.label),
      ["Button 0", "Button 1", "Button 2"],
    );
    const extra = structuredClone(three);
    extra.links.placements.push({
      ...extra.links.placements[0],
      id: "hero-extra",
      label: "Button extra",
      sortOrder: 9,
      emphasis: "secondary",
    });
    assert.equal(homepageStudioPreviewLinks(extra, "hero").length, 4);
  });

  it("announces a new tab, rejects HTML labels, and stays a keyboard anchor", () => {
    const hostile = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 1,
      document: {
        ...localDocument(),
        schemaVersion: 2,
        links: {
          destinations: [destination()],
          placements: [placement({ label: "Hello <script>alert(1)</script>" })],
        },
      },
    });
    assert.equal(hostile.ok, false);
    if (!hostile.ok) assert.equal(hostile.reason, "invalid-document");

    const document = version2({
      destinations: [destination()],
      placements: [
        placement({ label: "Tom & Nicole" }),
        placement({
          id: "portal-contact",
          surface: "contact",
          label: "Contact portal",
          emphasis: "secondary",
        }),
      ],
    });
    const html = htmlFor(document);
    assert.match(html, /target="_blank"/);
    assert.match(html, /rel="noopener noreferrer"/);
    assert.match(html, /opens in a new tab/);
    assert.match(html, /Tom &amp; Nicole/);
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /<a href="https:\/\/portal\.example\/nicole"/);
    assert.doesNotMatch(section(html, "hero"), /tabindex="-1"/);
    assert.doesNotMatch(section(html, "contact"), /tabindex="-1"/);
  });

  it("rejects a version 2 message from the wrong origin or source and does not strip links into version 1", () => {
    const document = version2({
      destinations: [destination()],
      placements: [placement(), placement({
        id: "essay",
        surface: "article",
        label: "Essay only",
      })],
    });
    const parent = {};
    const other = {};
    const message = {
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 1,
      document,
    };
    const origin = parseHomepageStudioPreviewMessage(message, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://evil.example",
      eventSource: parent as MessageEventSource,
      expectedSource: parent as MessageEventSource,
    });
    assert.equal(origin.ok, false);
    if (!origin.ok) assert.equal(origin.reason, "origin");
    const source = parseHomepageStudioPreviewMessage(message, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://studio.example",
      eventSource: other as MessageEventSource,
      expectedSource: parent as MessageEventSource,
    });
    assert.equal(source.ok, false);
    if (!source.ok) assert.equal(source.reason, "source-window");

    const resolved = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: document,
      canonicalLiveDocument: localDocument(),
    });
    assert.equal(resolved.ok, true);
    if (resolved.ok) {
      assert.equal(resolved.source, "unsaved-client");
      assert.equal(resolved.document.schemaVersion, 2);
      if (resolved.document.schemaVersion === 2) {
        assert.ok(resolved.document.links.placements.length > 0);
      }
    }
  });

  it("keeps the preview private and leaves public buttons on the profile columns", () => {
    for (const rel of [
      "lib/homepage-studio/preview-links.ts",
      "components/admin/studio/HomepageStudioPreviewV2Document.tsx",
      "components/admin/studio/HomepageStudioPreviewRenderer.tsx",
      "components/admin/studio/HomepageStudioPreviewFrameClient.tsx",
      "components/admin/studio/HomepageStudioArticlePreview.tsx",
      "lib/homepage-studio/preview-protocol.ts",
    ]) {
      const source = read(rel);
      assert.equal(source.includes("projectLegacyPublicLinks"), false, rel);
      assert.equal(source.includes("upgradeHomepageStudioDraftToV2"), false, rel);
      assert.equal(source.includes("from \"@/lib/prisma\""), false, rel);
      assert.equal(source.includes("saveVersionedHomepageStudioDraft"), false, rel);
    }
    assert.match(read("components/Hero.tsx"), /PublicBookingLinks/);
    assert.match(read("components/Contact.tsx"), /PublicBookingLinks/);
    assert.match(read("components/articles/ArticleHeadwayCta.tsx"), /PublicBookingLinks/);
    assert.match(read("lib/legacy-link-projection.ts"), /Book a Consultation on Headway/);
    assert.doesNotMatch(read("app/page.tsx"), /HomepageStudioPreviewV2Document/);
    assert.doesNotMatch(read("components/Hero.tsx"), /homepageStudioPreviewLinks/);
    assert.doesNotMatch(read("components/Contact.tsx"), /homepageStudioPreviewLinks/);
  });
});

describe("private version 2 preview in a browser", () => {
  it("focuses the document link and does not execute label text", async () => {
    const { chromium } = await import("@playwright/test");
    const previewDocument = version2({
      destinations: [destination()],
      placements: [placement({ label: "Portal home" })],
    });
    const markup = htmlFor(previewDocument);
    const browser = await chromium.launch({ channel: "chrome", headless: true });
    try {
      const page = await browser.newPage();
      await page.setContent(`<!doctype html><html><body>${markup}</body></html>`);
      const link = page.locator("#hero a[data-homepage-studio-preview-link]");
      assert.equal(await link.count(), 1);
      await link.focus();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      assert.equal(
        await link.evaluate((node) => node.ownerDocument.activeElement === node),
        true,
      );
      assert.equal(await link.getAttribute("target"), "_blank");
      assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
      assert.equal(await link.getAttribute("href"), portalUrl);
      assert.match(await link.innerText(), /Portal home/);
      assert.match(await link.innerText(), /opens in a new tab/);
      assert.equal(await page.locator("script").count(), 0);
      assert.equal(
        await page.locator("#hero").getByText("Book via Headway").count(),
        0,
      );
    } finally {
      await browser.close();
    }
  });
});
