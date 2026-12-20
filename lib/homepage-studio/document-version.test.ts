import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  fingerprintVersionedHomepageStudioDocument,
  inspectHomepageStudioDocumentCompatibility,
  parseHomepageStudioDocumentByVersion,
  parseHomepageStudioDocumentV2,
  readHomepageStudioSchemaVersion,
  serializeVersionedHomepageStudioFingerprintPayload,
} from "@/lib/homepage-studio/document-version";
import {
  fingerprintHomepageStudioContent,
  HOMEPAGE_CONTENT_FINGERPRINT_VERSION,
  serializeHomepageContentFingerprintPayload,
} from "@/lib/homepage-studio/fingerprint";
import {
  HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
  HOMEPAGE_STUDIO_PREVIEW_SOURCE,
  parseHomepageStudioPreviewMessage,
} from "@/lib/homepage-studio/preview-protocol";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  parseHomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";
import type { ExternalLinkDestinationInput, ExternalLinkPlacementInput } from "@/lib/external-links";

const root = path.resolve(__dirname, "..", "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function v1Document() {
  return sampleHomepageStudioDocument();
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

function v2Input(
  links?: {
    destinations: ExternalLinkDestinationInput[];
    placements: ExternalLinkPlacementInput[];
  },
) {
  const document = v1Document();
  return {
    schemaVersion: 2 as const,
    content: document.content,
    design: document.design,
    links: links ?? {
      destinations: [destination()],
      placements: [
        placement(),
        placement({
          id: "portal-contact",
          surface: "contact",
          label: "Patient portal",
          sortOrder: 0,
          emphasis: "secondary",
        }),
        placement({
          id: "portal-article",
          surface: "article",
          label: "Continue on the portal",
          sortOrder: 0,
          emphasis: "secondary",
        }),
      ],
    },
  };
}

function parsedV2(
  links?: {
    destinations: ExternalLinkDestinationInput[];
    placements: ExternalLinkPlacementInput[];
  },
) {
  const parsed = parseHomepageStudioDocumentV2(v2Input(links));
  assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.issues?.join("\n"));
  if (!parsed.ok) throw new Error("unreachable");
  assert.equal(parsed.document.schemaVersion, 2);
  return parsed.document;
}

describe("HomepageStudioDocument V1 compatibility", () => {
  it("parses an existing version 1 document unchanged", () => {
    const document = v1Document();
    const parsed = parseHomepageStudioDocument(document);
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.document.schemaVersion, 1);
    assert.deepEqual(parsed.document, document);
    assert.equal(HOMEPAGE_STUDIO_SCHEMA_VERSION, 1);
  });

  it("keeps the version 1 fingerprint identical to the current content fingerprint", () => {
    const document = v1Document();
    assert.equal(HOMEPAGE_CONTENT_FINGERPRINT_VERSION, 1);
    assert.equal(
      serializeVersionedHomepageStudioFingerprintPayload(document),
      serializeHomepageContentFingerprintPayload(document.content),
    );
    assert.equal(
      fingerprintVersionedHomepageStudioDocument(document),
      fingerprintHomepageStudioContent(document.content),
    );
  });

  it("rejects a links field on version 1", () => {
    const withLinks = { ...v1Document(), links: { destinations: [], placements: [] } };
    const parsed = parseHomepageStudioDocument(withLinks);
    assert.equal(parsed.ok, false);
    const dispatched = parseHomepageStudioDocumentByVersion(withLinks);
    assert.equal(dispatched.ok, false);
  });

  it("rejects schemaVersion 2 on the version 1 parser", () => {
    const parsed = parseHomepageStudioDocument(v2Input());
    assert.equal(parsed.ok, false);
  });
});

describe("HomepageStudioDocument V2 schema", () => {
  it("parses a valid version 2 document and preserves labels, flags, and emphasis", () => {
    const document = parsedV2();
    if (document.schemaVersion !== 2) return;
    assert.deepEqual(
      document.links.placements.map((item) => item.label),
      ["Open the portal", "Patient portal", "Continue on the portal"],
    );
    assert.equal(document.links.destinations[0]?.enabled, true);
    assert.equal(document.links.placements[0]?.visible, true);
    assert.equal(document.links.placements[0]?.emphasis, "primary");
    assert.equal(document.links.placements[1]?.emphasis, "secondary");
    assert.equal(document.content.profile.psychologyTodayUrl.length > 0, true);
  });

  it("orders placements by surface, then sortOrder, regardless of input order", () => {
    const input = v2Input();
    input.links.placements = [...input.links.placements].reverse();
    const parsed = parseHomepageStudioDocumentV2(input);
    assert.equal(parsed.ok, true);
    if (!parsed.ok || parsed.document.schemaVersion !== 2) return;
    assert.deepEqual(
      parsed.document.links.placements.map((item) => item.surface),
      ["hero", "contact", "article"],
    );
  });

  it("rejects unknown fields on the document and on a link", () => {
    const extraRoot = { ...v2Input(), note: "later" };
    assert.equal(parseHomepageStudioDocumentV2(extraRoot).ok, false);

    const extraDestination = v2Input({
      destinations: [{ ...destination(), note: "later" } as ExternalLinkDestinationInput],
      placements: [placement()],
    });
    const parsed = parseHomepageStudioDocumentV2(extraDestination);
    assert.equal(parsed.ok, false);
    if (!parsed.ok) {
      assert.match(parsed.issues?.join("\n") ?? "", /note/);
    }
  });

  it("rejects an invalid destination and a placement that points nowhere", () => {
    const badUrl = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [destination({ url: "javascript:alert(1)" })],
        placements: [placement()],
      }),
    );
    assert.equal(badUrl.ok, false);
    if (!badUrl.ok) assert.match(badUrl.issues?.join("\n") ?? "", /http/);

    const missing = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [destination()],
        placements: [placement({ linkId: "missing-destination" })],
      }),
    );
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.match(missing.issues?.join("\n") ?? "", /missing-destination/);
  });

  it("rejects duplicate ids, an unsupported surface, and too many visible buttons", () => {
    const duplicateDestination = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [
          destination(),
          destination({ id: "portal", url: "https://portal.example/other" }),
        ],
        placements: [placement()],
      }),
    );
    assert.equal(duplicateDestination.ok, false);

    const sharedId = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [destination({ id: "same" })],
        placements: [placement({ id: "same", linkId: "same" })],
      }),
    );
    assert.equal(sharedId.ok, false);
    if (!sharedId.ok) assert.match(sharedId.issues?.join("\n") ?? "", /both a destination and a placement/);

    const surface = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [destination()],
        placements: [placement({ surface: "navbar" })],
      }),
    );
    assert.equal(surface.ok, false);
    if (!surface.ok) assert.match(surface.issues?.join("\n") ?? "", /navbar/);

    const overCap = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [destination()],
        placements: [0, 1, 2, 3].map((index) =>
          placement({
            id: `hero-${index}`,
            label: `Hero ${index}`,
            sortOrder: index,
            emphasis: index === 0 ? "primary" : "secondary",
          }),
        ),
      }),
    );
    assert.equal(overCap.ok, false);
    if (!overCap.ok) assert.match(overCap.issues?.join("\n") ?? "", /maximum is 3/);
  });

  it("does not count a hidden placement or a disabled destination toward the cap", () => {
    const hidden = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [destination()],
        placements: [0, 1, 2, 3].map((index) =>
          placement({
            id: `hero-${index}`,
            label: `Hero ${index}`,
            sortOrder: index,
            visible: index < 3,
            emphasis: index === 0 ? "primary" : "secondary",
          }),
        ),
      }),
    );
    assert.equal(hidden.ok, true);
    if (hidden.ok && hidden.document.schemaVersion === 2) {
      assert.equal(hidden.document.links.placements[3]?.visible, false);
      assert.equal(hidden.document.links.placements[3]?.label, "Hero 3");
    }

    const disabled = parseHomepageStudioDocumentV2(
      v2Input({
        destinations: [destination({ enabled: false })],
        placements: [0, 1, 2, 3].map((index) =>
          placement({
            id: `hero-${index}`,
            label: `Hero ${index}`,
            sortOrder: index,
            emphasis: index === 0 ? "primary" : "secondary",
          }),
        ),
      }),
    );
    assert.equal(disabled.ok, true);
    if (disabled.ok && disabled.document.schemaVersion === 2) {
      assert.equal(disabled.document.links.destinations[0]?.enabled, false);
      assert.equal(disabled.document.links.placements.length, 4);
    }
  });
});

describe("Homepage Studio version dispatch", () => {
  it("dispatches version 1 and version 2 without converting either", () => {
    const v1 = parseHomepageStudioDocumentByVersion(v1Document());
    assert.equal(v1.ok, true);
    if (v1.ok) {
      assert.equal(v1.document.schemaVersion, 1);
      assert.equal("links" in v1.document, false);
    }

    const v2 = parseHomepageStudioDocumentByVersion(v2Input());
    assert.equal(v2.ok, true);
    if (v2.ok) assert.equal(v2.document.schemaVersion, 2);

    const asV2 = parseHomepageStudioDocumentV2(v1Document());
    assert.equal(asV2.ok, false);
    if (!asV2.ok) assert.match(asV2.reason, /not converted/);
  });

  it("rejects a missing version and an unsupported version", () => {
    const document = v1Document();
    const missing: Record<string, unknown> = { ...document };
    delete missing.schemaVersion;
    const missingResult = readHomepageStudioSchemaVersion(missing);
    assert.equal(missingResult.ok, false);
    if (!missingResult.ok) assert.match(missingResult.reason, /missing schemaVersion/);
    const missingParse = parseHomepageStudioDocumentByVersion(missing);
    assert.equal(missingParse.ok, false);

    const unsupported = readHomepageStudioSchemaVersion({ ...document, schemaVersion: 3 });
    assert.equal(unsupported.ok, false);
    if (!unsupported.ok) assert.match(unsupported.reason, /not supported/);
    assert.equal(
      parseHomepageStudioDocumentByVersion({ ...document, schemaVersion: "2" }).ok,
      false,
    );
  });

  it("inspects compatibility without treating version 2 as a version 1 draft", () => {
    const v1 = inspectHomepageStudioDocumentCompatibility(v1Document());
    assert.equal(v1.valid, true);
    assert.equal(v1.schemaVersion, 1);
    assert.equal(v1.acceptedByCurrentV1DraftService, true);

    const v2 = inspectHomepageStudioDocumentCompatibility(v2Input());
    assert.equal(v2.valid, true);
    assert.equal(v2.schemaVersion, 2);
    assert.equal(v2.acceptedByCurrentV1DraftService, false);
  });
});

describe("versioned Homepage Studio fingerprints", () => {
  it("changes when link label, URL, order, visibility, enabled, or emphasis changes", () => {
    const base = parsedV2();
    const baseHash = fingerprintVersionedHomepageStudioDocument(base);
    assert.match(baseHash, /^[a-f0-9]{64}$/);
    assert.equal(fingerprintVersionedHomepageStudioDocument(parsedV2()), baseHash);

    const cases = [
      v2Input({
        destinations: [destination()],
        placements: [
          placement({ label: "Open the other portal" }),
          placement({
            id: "portal-contact",
            surface: "contact",
            label: "Patient portal",
            sortOrder: 0,
            emphasis: "secondary",
          }),
        ],
      }),
      v2Input({
        destinations: [destination({ url: "https://portal.example/nicole?ref=studio" })],
        placements: [placement()],
      }),
      v2Input({
        destinations: [destination()],
        placements: [
          placement({ sortOrder: 1, emphasis: "secondary" }),
          placement({
            id: "portal-hero-2",
            label: "Second hero",
            sortOrder: 0,
            emphasis: "primary",
          }),
        ],
      }),
      v2Input({
        destinations: [destination()],
        placements: [placement({ visible: false })],
      }),
      v2Input({
        destinations: [destination({ enabled: false })],
        placements: [placement()],
      }),
      v2Input({
        destinations: [destination()],
        placements: [placement({ emphasis: "secondary" })],
      }),
    ];

    for (const input of cases) {
      const parsed = parseHomepageStudioDocumentV2(input);
      assert.equal(parsed.ok, true, parsed.ok ? "" : parsed.issues?.join("\n"));
      if (!parsed.ok) continue;
      assert.notEqual(fingerprintVersionedHomepageStudioDocument(parsed.document), baseHash);
    }
  });

  it("does not reuse a version 1 fingerprint for the same content once links exist", () => {
    const v1 = v1Document();
    const v2 = parsedV2({ destinations: [], placements: [] });
    assert.notEqual(
      fingerprintVersionedHomepageStudioDocument(v1),
      fingerprintVersionedHomepageStudioDocument(v2),
    );
    const payload = serializeVersionedHomepageStudioFingerprintPayload(v2);
    assert.match(payload, /"v":2/);
    assert.match(payload, /"links"/);
    assert.equal(payload.includes("forest-gold"), false);
  });
});

describe("H5.6-E draft and preview isolation", () => {
  const untouched = [
    "lib/homepage-studio/document-to-site-content.ts",
    "lib/homepage-studio/index.ts",
    "components/Hero.tsx",
    "components/Contact.tsx",
    "components/articles/ArticleHeadwayCta.tsx",
  ];

  it("does not import the version 2 module from the public site", () => {
    for (const rel of untouched) {
      const source = read(rel);
      assert.equal(source.includes("document-version"), false, rel);
      assert.equal(source.includes("HomepageStudioDocumentV2"), false, rel);
      assert.equal(source.includes("fingerprintVersionedHomepageStudioDocument"), false, rel);
    }
    assert.match(read("lib/homepage-studio/service.ts"), /parseHomepageStudioDocument\(/);
    assert.match(
      read("lib/homepage-studio/preview-protocol.ts"),
      /parseHomepageStudioDocumentByVersion\(/,
    );
    assert.match(read("components/Hero.tsx"), /PublicBookingLinks/);
    assert.match(read("components/Contact.tsx"), /PublicBookingLinks/);
    assert.match(read("components/articles/ArticleHeadwayCta.tsx"), /PublicBookingLinks/);
    assert.match(read("lib/legacy-link-projection.ts"), /Book via Headway/);
  });

  it("accepts a version 2 preview document without treating it as version 1", () => {
    const parsed = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 1,
      document: v2Input(),
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok && parsed.message.type === "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT") {
      assert.equal(parsed.message.document.schemaVersion, 2);
    }
    assert.equal(parseHomepageStudioDocument(v2Input()).ok, false);

    const v1 = parseHomepageStudioPreviewMessage({
      source: HOMEPAGE_STUDIO_PREVIEW_SOURCE,
      protocolVersion: HOMEPAGE_STUDIO_PREVIEW_PROTOCOL_VERSION,
      type: "HOMEPAGE_STUDIO_PREVIEW_SET_DOCUMENT",
      sequence: 1,
      document: v1Document(),
    });
    assert.equal(v1.ok, true);
  });
});
