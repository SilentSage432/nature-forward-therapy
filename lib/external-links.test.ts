import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { externalLinkActivation } from "@/lib/external-link-activation";
import {
  EXTERNAL_LINK_URL_MAX,
  EXTERNAL_LINK_VISIBLE_CAPS,
  normalizeExternalLinkUrl,
  readExternalLinkUrl,
  validateExternalLinkConfiguration,
  type ExternalLinkDestinationInput,
  type ExternalLinkPlacementInput,
} from "@/lib/external-links";
import { normalizeOptionalHeadwayUrl } from "@/lib/headway-url";
import { HOMEPAGE_CONTENT_FINGERPRINT_VERSION } from "@/lib/homepage-studio/fingerprint";
import {
  HOMEPAGE_STUDIO_SCHEMA_VERSION,
  parseHomepageStudioDocument,
} from "@/lib/homepage-studio/schema";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

const root = path.resolve(__dirname, "..");

function read(rel: string) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function destination(
  overrides: Partial<ExternalLinkDestinationInput> = {},
): ExternalLinkDestinationInput {
  return {
    id: "dest-portal",
    url: "https://portal.example/start?ref=nft#welcome",
    enabled: true,
    ...overrides,
  };
}

function placement(
  overrides: Partial<ExternalLinkPlacementInput> = {},
): ExternalLinkPlacementInput {
  return {
    id: "place-hero",
    linkId: "dest-portal",
    surface: "hero",
    label: "Open the portal",
    sortOrder: 0,
    visible: true,
    emphasis: "secondary",
    ...overrides,
  };
}

describe("external link URL validation", () => {
  it("keeps query, fragment, host case, and trailing slash", () => {
    const url = "https://Example.COM/Path/?utm=1&b=2#section";
    assert.equal(normalizeExternalLinkUrl(`  ${url}  `), url);
    assert.equal(normalizeExternalLinkUrl("https://example.com"), "https://example.com");
    assert.equal(normalizeExternalLinkUrl("https://example.com/"), "https://example.com/");
  });

  it("rejects empty, relative, unsupported schemes, missing hosts, and credentials", () => {
    for (const value of [
      "",
      "   ",
      "/schedule",
      "//example.com/a",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "mailto:practice@example.com",
      "http://",
      "https://user:secret@example.com/a",
      "https://user@example.com/a",
    ]) {
      assert.throws(() => normalizeExternalLinkUrl(value), /http or https|empty|host|password|username/i);
    }
  });

  it("rejects an over-long URL and does not fetch", () => {
    const huge = `https://example.com/${"a".repeat(2100)}`;
    assert.throws(() => normalizeExternalLinkUrl(huge), /2048/);
    assert.equal(normalizeExternalLinkUrl("https://headway.example/nicole").includes("headway"), true);
  });

  it("readExternalLinkUrl returns an accepted address and null for everything else", () => {
    const https = "https://Example.COM/Path/?utm=1&b=2#section";
    const http = "http://psychologytoday.example.test/nicole";
    assert.equal(readExternalLinkUrl(https), https);
    assert.equal(readExternalLinkUrl(http), http);
    assert.equal(readExternalLinkUrl(`  ${https}  `), https);
    assert.equal(readExternalLinkUrl("https://example.com/a%20b"), "https://example.com/a%20b");
    const prefix = "https://example.com/";
    const atLimit = prefix + "a".repeat(EXTERNAL_LINK_URL_MAX - prefix.length);
    assert.equal(readExternalLinkUrl(atLimit), atLimit);
    const tooLong = atLimit + "a";
    for (const value of [
      "",
      "   ",
      null,
      undefined,
      12,
      { href: https },
      "/schedule",
      "//example.com/a",
      "javascript:alert(1)",
      "data:text/html,hi",
      "file:///etc/passwd",
      "https://user:secret@example.com/a",
      "https://user@example.com/a",
      "https://example.com/a b",
      "http://",
      "not a url",
      tooLong,
    ]) {
      assert.equal(readExternalLinkUrl(value), null, String(value));
    }
  });

  it("does not weaken blank Headway", () => {
    assert.equal(normalizeOptionalHeadwayUrl(""), "");
    assert.equal(normalizeOptionalHeadwayUrl("  "), "");
  });
});

describe("external link placement validation", () => {
  it("accepts one destination on two surfaces with different labels", () => {
    const result = validateExternalLinkConfiguration({
      destinations: [destination()],
      placements: [
        placement({ id: "b", surface: "contact", label: "Contact portal", sortOrder: 1, emphasis: "primary" }),
        placement(),
      ],
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.destinations[0].purpose, "resource");
    assert.deepEqual(
      result.placements.map((item) => item.surface),
      ["hero", "contact"],
    );
    assert.equal(result.placements[0].label, "Open the portal");
    assert.equal(result.placements[1].label, "Contact portal");
  });

  it("defaults an omitted purpose to resource and rejects an unknown purpose", () => {
    const omitted = validateExternalLinkConfiguration({
      destinations: [destination()],
      placements: [],
    });
    assert.equal(omitted.ok, true);
    if (omitted.ok) assert.equal(omitted.destinations[0].purpose, "resource");

    const unknown = validateExternalLinkConfiguration({
      destinations: [destination({ purpose: "headway" })],
      placements: [],
    });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.issues[0].code, "INVALID_PURPOSE");
  });

  it("rejects a fourth visible hero button without shortening the set", () => {
    const placements = [0, 1, 2, 3].map((order) =>
      placement({
        id: `p${order}`,
        label: `Button ${order}`,
        sortOrder: order,
      }),
    );
    const result = validateExternalLinkConfiguration({
      destinations: [destination()],
      placements,
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    const cap = result.issues.find((item) => item.code === "VISIBLE_CAP");
    assert.ok(cap);
    assert.match(cap.message, /4 visible/);
    assert.match(cap.message, new RegExp(String(EXTERNAL_LINK_VISIBLE_CAPS.hero)));
    assert.match(cap.message, /Nothing was removed/);
    assert.equal("placements" in result, false);
  });

  it("does not count a hidden placement or a disabled destination toward the cap", () => {
    const hidden = validateExternalLinkConfiguration({
      destinations: [destination()],
      placements: [0, 1, 2, 3].map((order) =>
        placement({
          id: `p${order}`,
          label: `Button ${order}`,
          sortOrder: order,
          visible: order < 3,
        }),
      ),
    });
    assert.equal(hidden.ok, true);

    const disabled = validateExternalLinkConfiguration({
      destinations: [destination({ enabled: false })],
      placements: [0, 1, 2, 3].map((order) =>
        placement({ id: `p${order}`, label: `Button ${order}`, sortOrder: order }),
      ),
    });
    assert.equal(disabled.ok, true);
  });

  it("rejects unknown surfaces, duplicate ids, duplicate order, HTML labels, and a missing destination", () => {
    const result = validateExternalLinkConfiguration({
      destinations: [destination({ id: "dest-portal" }), destination({ id: "dest-portal" })],
      placements: [
        placement({ surface: "footer" }),
        placement({ id: "place-hero", label: "<script>alert(1)</script>" }),
        placement({ id: "other", linkId: "missing", sortOrder: 0 }),
        placement({ id: "dup-order", label: "Second", sortOrder: 0 }),
      ],
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    const codes = result.issues.map((item) => item.code);
    assert.ok(codes.includes("DUPLICATE_ID"));
    assert.ok(codes.includes("INVALID_SURFACE"));
    assert.ok(codes.includes("INVALID_LABEL"));
    assert.ok(codes.includes("MISSING_DESTINATION"));
    assert.ok(codes.includes("DUPLICATE_ORDER"));
    assert.match(result.issues.find((item) => item.code === "INVALID_SURFACE")!.message, /not discarded/);
  });

  it("rejects a second primary on the same surface, including a hidden one", () => {
    const result = validateExternalLinkConfiguration({
      destinations: [destination()],
      placements: [
        placement({ emphasis: "primary" }),
        placement({
          id: "hidden-primary",
          label: "Hidden primary",
          sortOrder: 1,
          visible: false,
          emphasis: "primary",
        }),
      ],
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.issues.some((item) => item.code === "DUPLICATE_PRIMARY"));
  });
});

describe("external link activation contract", () => {
  it("keeps the operator label and announces a new tab separately", () => {
    const activation = externalLinkActivation("Open the portal");
    assert.equal(activation.visibleLabel, "Open the portal");
    assert.equal(activation.screenReaderText, "opens in a new tab");
    assert.equal(activation.visibleLabel.includes(activation.screenReaderText), false);
    assert.equal(activation.target, "_blank");
    assert.equal(activation.rel, "noopener noreferrer");
    assert.equal(activation.element, "a");
  });
});

describe("H5.6-B leaves public rendering and Studio V1 alone", () => {
  it("public booking buttons use the shared read helper and not the projection writer", () => {
    for (const rel of [
      "components/Hero.tsx",
      "components/Contact.tsx",
      "components/articles/ArticleHeadwayCta.tsx",
    ]) {
      const source = read(rel);
      assert.match(source, /PublicBookingLinks/);
      assert.doesNotMatch(source, /legacy-link-projection|external-link-activation|validateExternalLinkConfiguration/);
    }
    assert.match(read("components/public/PublicBookingLinks.tsx"), /readExternalLinkUrl/);
    assert.match(read("lib/legacy-link-projection.ts"), /Book via Headway/);
    assert.match(read("lib/legacy-link-projection.ts"), /Psychology Today/);
    assert.match(read("lib/legacy-link-projection.ts"), /Book a Consultation on Headway/);
  });

  it("keeps HomepageStudioDocument V1 strict and the fingerprint version unchanged", () => {
    assert.equal(HOMEPAGE_STUDIO_SCHEMA_VERSION, 1);
    assert.equal(HOMEPAGE_CONTENT_FINGERPRINT_VERSION, 1);
    const document = sampleHomepageStudioDocument();
    const withLinks = { ...document, links: [] };
    const parsed = parseHomepageStudioDocument(withLinks);
    assert.equal(parsed.ok, false);
  });

  it("the manual SQL inserts nothing and does not alter profile columns", () => {
    const sql = read("prisma/migrations-manual/nft-studio-009-h56b-external-links.sql");
    const executable = sql.replace(/--.*$/gm, "");
    assert.doesNotMatch(executable, /INSERT\s+INTO/i);
    assert.doesNotMatch(executable, /ALTER\s+TABLE/i);
    assert.doesNotMatch(executable, /headwayUrl|psychologyTodayUrl|PractitionerProfile/);
    assert.match(executable, /ON DELETE RESTRICT/);
  });
});
