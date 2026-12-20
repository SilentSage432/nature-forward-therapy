import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { HOMEPAGE_STUDIO_SCHEMA_VERSION } from "@/lib/homepage-studio/schema";
import { parseHomepageStudioDocument } from "@/lib/homepage-studio/schema";
import { siteContentFromHomepageStudioDocument } from "@/lib/homepage-studio/document-to-site-content";
import { resolveHomepageStudioPreviewDocument } from "@/lib/homepage-studio/preview-precedence";
import {
  HOMEPAGE_STUDIO_PREVIEW_SOURCE,
  createHomepageStudioPreviewReadyMessage,
  createHomepageStudioPreviewSectionSelectedMessage,
  createHomepageStudioPreviewSetDocumentMessage,
  createHomepageStudioPreviewSetViewportMessage,
  createHomepageStudioPreviewValidationErrorMessage,
  parseHomepageStudioPreviewMessage,
  shouldApplyHomepageStudioPreviewSequence,
} from "@/lib/homepage-studio/preview-protocol";
import {
  HOMEPAGE_STUDIO_PREVIEW_VIEWPORTS,
  getHomepageStudioPreviewViewport,
  isHomepageStudioPreviewViewportMode,
} from "@/lib/homepage-studio/preview-viewport";
import {
  HOMEPAGE_STUDIO_SECTION_IDS,
  isHomepageStudioSectionId,
  resolveHomepageStudioSectionId,
} from "@/lib/homepage-studio/sections";
import {
  HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_MUTATION_IMPORTS,
  HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_PUBLIC_IMPORTS,
} from "@/lib/homepage-studio/preview-activation";
import { cloneCanonicalSiteDesign } from "@/lib/site-design/defaults";
import { FALLBACK_CONTENT } from "@/lib/types";
import { createStudioPreviewDocumentId } from "@/lib/site-design/preview-handshake";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

function sampleDocument(overrides?: Record<string, unknown>) {
  return {
    schemaVersion: HOMEPAGE_STUDIO_SCHEMA_VERSION,
    content: {
      profile: {
        name: FALLBACK_CONTENT.profile.name,
        credentials: FALLBACK_CONTENT.profile.credentials,
        location: FALLBACK_CONTENT.profile.location,
        phone: FALLBACK_CONTENT.profile.phone,
        fax: FALLBACK_CONTENT.profile.fax,
        publicEmail: FALLBACK_CONTENT.profile.publicEmail,
        tagline: FALLBACK_CONTENT.profile.tagline,
        bio: FALLBACK_CONTENT.profile.bio,
        bioHighlight: FALLBACK_CONTENT.profile.bioHighlight,
        headshotPath: FALLBACK_CONTENT.profile.headshotPath,
        headwayUrl: FALLBACK_CONTENT.profile.headwayUrl,
        psychologyTodayUrl: FALLBACK_CONTENT.profile.psychologyTodayUrl,
        heroBackgroundUrl: FALLBACK_CONTENT.profile.heroBackgroundUrl,
        aboutImageUrl: FALLBACK_CONTENT.profile.aboutImageUrl,
        specialtiesImageUrl: FALLBACK_CONTENT.profile.specialtiesImageUrl,
        contactImageUrl: FALLBACK_CONTENT.profile.contactImageUrl,
      },
      specialties: FALLBACK_CONTENT.specialties.map(
        ({ title, icon, description, sortOrder }) => ({
          title,
          icon,
          description,
          sortOrder,
        }),
      ),
      focusTags: FALLBACK_CONTENT.focusTags.map(({ label, sortOrder }) => ({
        label,
        sortOrder,
      })),
      practice: {
        expertise: [...FALLBACK_CONTENT.practice.expertise],
        therapyTypes: [...FALLBACK_CONTENT.practice.therapyTypes],
        processSteps: FALLBACK_CONTENT.practice.processSteps.map((step) => ({
          ...step,
        })),
        paymentMethods: [...FALLBACK_CONTENT.practice.paymentMethods],
        insurances: [...FALLBACK_CONTENT.practice.insurances],
      },
    },
    design: cloneCanonicalSiteDesign(),
    ...overrides,
  };
}

function read(rel: string): string {
  return fs.readFileSync(path.join(repoRoot, rel), "utf8");
}

describe("H4 preview document mapping", () => {
  it("maps a valid HomepageStudioDocument into SiteContent for HomePresentation", () => {
    const parsed = parseHomepageStudioDocument(sampleDocument());
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const content = siteContentFromHomepageStudioDocument(parsed.document);
    assert.equal(content.profile.name, FALLBACK_CONTENT.profile.name);
    assert.equal(content.specialties.length, FALLBACK_CONTENT.specialties.length);
    assert.equal(content.site.siteTitle, FALLBACK_CONTENT.site.siteTitle);
    assert.equal(
      content.profile.footerCredit,
      FALLBACK_CONTENT.profile.footerCredit,
    );
    assert.match(content.profile.id, /^homepage-studio-preview-/);
  });

  it("rejects invalid documents at the schema boundary (no silent recovery)", () => {
    const parsed = parseHomepageStudioDocument(
      sampleDocument({ schemaVersion: 99 }),
    );
    assert.equal(parsed.ok, false);
  });
});

describe("H4 preview document precedence", () => {
  it("prefers validated unsaved client document", () => {
    const unsaved = sampleDocument({
      content: {
        ...sampleDocument().content,
        profile: {
          ...sampleDocument().content.profile,
          name: "Unsaved Name",
        },
      },
    });
    const draft = sampleDocument({
      content: {
        ...sampleDocument().content,
        profile: {
          ...sampleDocument().content.profile,
          name: "Draft Name",
        },
      },
    });
    const live = sampleDocument({
      content: {
        ...sampleDocument().content,
        profile: {
          ...sampleDocument().content.profile,
          name: "Live Name",
        },
      },
    });
    const result = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: unsaved,
      persistedDraftDocument: draft,
      canonicalLiveDocument: live,
    });
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.source, "unsaved-client");
      assert.equal(result.document.content.profile.name, "Unsaved Name");
    }
  });

  it("falls back to persisted draft, then live, when higher tiers absent", () => {
    const draft = sampleDocument({
      content: {
        ...sampleDocument().content,
        profile: {
          ...sampleDocument().content.profile,
          name: "Draft Name",
        },
      },
    });
    const live = sampleDocument({
      content: {
        ...sampleDocument().content,
        profile: {
          ...sampleDocument().content.profile,
          name: "Live Name",
        },
      },
    });
    const fromDraft = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: null,
      persistedDraftDocument: draft,
      canonicalLiveDocument: live,
    });
    assert.equal(fromDraft.ok, true);
    if (fromDraft.ok) {
      assert.equal(fromDraft.source, "persisted-draft");
      assert.equal(fromDraft.document.content.profile.name, "Draft Name");
    }

    const fromLive = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: null,
      persistedDraftDocument: null,
      canonicalLiveDocument: live,
    });
    assert.equal(fromLive.ok, true);
    if (fromLive.ok) {
      assert.equal(fromLive.source, "canonical-live");
      assert.equal(fromLive.document.content.profile.name, "Live Name");
    }
  });

  it("does not silently fall back to live when unsaved private document is invalid", () => {
    const result = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: { schemaVersion: 1, content: {}, design: {} },
      persistedDraftDocument: sampleDocument(),
      canonicalLiveDocument: sampleDocument(),
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.blockedSource, "unsaved-client");
      assert.match(result.message, /Live content was not substituted/);
    }
  });

  it("does not silently fall back to live when persisted draft is invalid", () => {
    const result = resolveHomepageStudioPreviewDocument({
      unsavedClientDocument: null,
      persistedDraftDocument: { not: "a document" },
      canonicalLiveDocument: sampleDocument(),
    });
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.blockedSource, "persisted-draft");
    }
  });
});

describe("H4 iframe protocol", () => {
  const parent = { id: "parent" };
  const frame = { id: "frame" };

  it("accepts READY and SET_DOCUMENT with origin/source validation", () => {
    const documentId = createStudioPreviewDocumentId();
    const ready = createHomepageStudioPreviewReadyMessage(documentId);
    const readyParsed = parseHomepageStudioPreviewMessage(ready, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://studio.example",
      eventSource: frame as unknown as MessageEventSource,
      expectedSource: frame as unknown as MessageEventSource,
    });
    assert.equal(readyParsed.ok, true);

    const parsedDoc = parseHomepageStudioDocument(sampleDocument());
    assert.equal(parsedDoc.ok, true);
    if (!parsedDoc.ok) return;
    const setDoc = createHomepageStudioPreviewSetDocumentMessage({
      sequence: 1,
      document: parsedDoc.document,
    });
    const setParsed = parseHomepageStudioPreviewMessage(setDoc, {
      expectedOrigin: "https://studio.example",
      actualOrigin: "https://studio.example",
      eventSource: parent as unknown as MessageEventSource,
      expectedSource: parent as unknown as MessageEventSource,
    });
    assert.equal(setParsed.ok, true);
    if (setParsed.ok) {
      assert.equal(setParsed.message.type, "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT");
    }
  });

  it("rejects wrong origin, wrong source window, and Design protocol channel", () => {
    const documentId = createStudioPreviewDocumentId();
    const ready = createHomepageStudioPreviewReadyMessage(documentId);
    assert.equal(
      parseHomepageStudioPreviewMessage(ready, {
        expectedOrigin: "https://studio.example",
        actualOrigin: "https://evil.example",
        eventSource: frame as unknown as MessageEventSource,
        expectedSource: frame as unknown as MessageEventSource,
      }).ok,
      false,
    );
    assert.equal(
      parseHomepageStudioPreviewMessage(ready, {
        expectedOrigin: "https://studio.example",
        actualOrigin: "https://studio.example",
        eventSource: parent as unknown as MessageEventSource,
        expectedSource: frame as unknown as MessageEventSource,
      }).ok,
      false,
    );
    assert.equal(
      parseHomepageStudioPreviewMessage(
        {
          source: "nft-studio-preview",
          protocolVersion: 1,
          type: "STUDIO_PREVIEW_READY",
          documentId,
        },
        {
          expectedOrigin: "https://studio.example",
          actualOrigin: "https://studio.example",
          eventSource: frame as unknown as MessageEventSource,
          expectedSource: frame as unknown as MessageEventSource,
        },
      ).ok,
      false,
    );
    assert.equal(HOMEPAGE_STUDIO_PREVIEW_SOURCE, "nft-homepage-studio-preview");
  });

  it("rejects stale sequences and invalid SET_DOCUMENT payloads", () => {
    assert.equal(shouldApplyHomepageStudioPreviewSequence(3, 4), true);
    assert.equal(shouldApplyHomepageStudioPreviewSequence(3, 3), false);
    assert.equal(shouldApplyHomepageStudioPreviewSequence(3, 2), false);

    const invalid = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: 1,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 1,
      document: { schemaVersion: 99 },
    });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.reason, "invalid-document");
  });

  it("carries section selection and viewport mode messages", () => {
    const sectionMsg = createHomepageStudioPreviewSectionSelectedMessage({
      sequence: 2,
      sectionId: "about",
    });
    const sectionParsed = parseHomepageStudioPreviewMessage(sectionMsg);
    assert.equal(sectionParsed.ok, true);
    if (sectionParsed.ok) {
      assert.equal(
        sectionParsed.message.type,
        "HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED",
      );
      if (sectionParsed.message.type === "HOMEPAGE_STUDIO_PREVIEW_SECTION_SELECTED") {
        assert.equal(sectionParsed.message.sectionId, "about");
      }
    }

    const viewportMsg = createHomepageStudioPreviewSetViewportMessage({
      sequence: 3,
      mode: "mobile",
    });
    const viewportParsed = parseHomepageStudioPreviewMessage(viewportMsg);
    assert.equal(viewportParsed.ok, true);

    const validation = createHomepageStudioPreviewValidationErrorMessage({
      sequence: 4,
      message: "blocked",
      issues: ["content.profile.name: Required"],
    });
    assert.equal(parseHomepageStudioPreviewMessage(validation).ok, true);
  });
});

describe("H4 section identifiers", () => {
  it("recognizes stable homepage section ids used by public components", () => {
    for (const id of HOMEPAGE_STUDIO_SECTION_IDS) {
      assert.equal(isHomepageStudioSectionId(id), true);
    }
    assert.equal(isHomepageStudioSectionId("navbar"), false);

    const hero = read("components/Hero.tsx");
    const about = read("components/About.tsx");
    const specialties = read("components/Specialties.tsx");
    const contact = read("components/Contact.tsx");
    assert.match(hero, /id=["']hero["']/);
    assert.match(about, /id=["']about["']/);
    assert.match(specialties, /id=["']specialties["']/);
    assert.match(contact, /id=["']contact["']/);
  });

  it("resolves section id from nested event targets via DOM walk", () => {
    const section = {
      id: "about",
      parentElement: null as null,
      getAttribute: () => null,
    };
    const child = {
      id: "",
      parentElement: section,
      getAttribute: (name: string) =>
        name === "data-homepage-studio-section" ? null : null,
    };
    const viaData = {
      id: "",
      parentElement: null as null,
      getAttribute: (name: string) =>
        name === "data-homepage-studio-section" ? "specialties" : null,
    };
    assert.equal(resolveHomepageStudioSectionId(null), null);
    assert.equal(
      resolveHomepageStudioSectionId(child as unknown as EventTarget),
      "about",
    );
    assert.equal(
      resolveHomepageStudioSectionId(viaData as unknown as EventTarget),
      "specialties",
    );
  });
});

describe("H4 desktop/mobile viewport contract", () => {
  it("uses one document with responsive frame specs", () => {
    assert.equal(isHomepageStudioPreviewViewportMode("desktop"), true);
    assert.equal(isHomepageStudioPreviewViewportMode("tablet"), false);
    const desktop = getHomepageStudioPreviewViewport("desktop");
    const mobile = getHomepageStudioPreviewViewport("mobile");
    assert.equal(desktop.maxWidthClass, "max-w-6xl");
    assert.equal(mobile.maxWidthClass, "max-w-[390px]");
    assert.ok(desktop.iframeHeightPx >= 700);
    assert.equal(
      Object.keys(HOMEPAGE_STUDIO_PREVIEW_VIEWPORTS).sort().join(","),
      "desktop,mobile",
    );
  });
});

describe("H4 private draft isolation + mutation boundaries", () => {
  it("does not mount Homepage Studio preview into public or current Studio routes", () => {
    const publicPage = read("app/page.tsx");
    const designPage = read("app/admin/studio/design/page.tsx");
    const overview = read("app/admin/studio/page.tsx");
    const previewFrame = read("app/admin/studio/preview-frame/page.tsx");
    const designEditor = read("components/admin/studio/DesignEditor.tsx");

    for (const forbidden of HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_PUBLIC_IMPORTS) {
      assert.equal(publicPage.includes(forbidden), false, `public: ${forbidden}`);
      assert.equal(designPage.includes(forbidden), false, `design: ${forbidden}`);
      assert.equal(overview.includes(forbidden), false, `overview: ${forbidden}`);
      assert.equal(
        previewFrame.includes(forbidden),
        false,
        `preview-frame: ${forbidden}`,
      );
      assert.equal(
        designEditor.includes(forbidden),
        false,
        `DesignEditor: ${forbidden}`,
      );
    }

    assert.match(previewFrame, /StudioPreviewFrameClient/);
    assert.doesNotMatch(previewFrame, /HomepageStudioPreviewFrameClient/);
  });

  it("preview infrastructure source does not import CMS/SiteDesign/H3 writers", () => {
    const files = [
      "lib/homepage-studio/preview-protocol.ts",
      "lib/homepage-studio/preview-precedence.ts",
      "lib/homepage-studio/document-to-site-content.ts",
      "lib/homepage-studio/preview-viewport.ts",
      "lib/homepage-studio/sections.ts",
      "components/admin/studio/HomepageStudioPreviewRenderer.tsx",
      "components/admin/studio/HomepageStudioPreviewV2Document.tsx",
      "components/admin/studio/HomepageStudioPreviewFrameClient.tsx",
      "components/admin/studio/HomepageStudioPreviewPane.tsx",
      "lib/homepage-studio/preview-links.ts",
    ];
    for (const file of files) {
      const source = read(file);
      for (const symbol of HOMEPAGE_STUDIO_PREVIEW_FORBIDDEN_MUTATION_IMPORTS) {
        assert.equal(
          source.includes(symbol),
          false,
          `${file} must not reference ${symbol}`,
        );
      }
      assert.doesNotMatch(
        source,
        /from ["']@\/lib\/homepage-studio\/service["']/,
      );
      assert.doesNotMatch(source, /from ["']@\/lib\/actions\//);
    }

    // Activation module may list forbidden symbol names as string constants
    // for isolation tests, but must not import mutation modules.
    const activation = read("lib/homepage-studio/preview-activation.ts");
    assert.doesNotMatch(
      activation,
      /from ["']@\/lib\/homepage-studio\/service["']/,
    );
    assert.doesNotMatch(activation, /from ["']@\/lib\/actions\//);
    assert.doesNotMatch(activation, /from ["']@\/lib\/site-design\/service["']/);
  });

  it("keeps Design protocol and Homepage Studio protocol on separate channels", () => {
    const designProtocol = read("lib/site-design/preview-protocol.ts");
    const homepageProtocol = read("lib/homepage-studio/preview-protocol.ts");
    assert.match(designProtocol, /nft-studio-preview/);
    assert.match(homepageProtocol, /nft-homepage-studio-preview/);
    assert.doesNotMatch(designProtocol, /nft-homepage-studio-preview/);
    assert.doesNotMatch(homepageProtocol, /STUDIO_PREVIEW_SET_DESIGN/);
  });

  it("public homepage still renders through HomePresentation only", () => {
    const publicPage = read("app/page.tsx");
    assert.match(publicPage, /HomePresentation/);
    assert.doesNotMatch(publicPage, /HomepageStudioPreview/);
    assert.doesNotMatch(publicPage, /resolveHomepageStudioPreviewDocument/);
  });
});
