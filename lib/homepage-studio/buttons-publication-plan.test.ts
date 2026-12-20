/**
 * NFT-STUDIO-009-H6-B — pure buttons publication planner.
 * No database, network, clock, or publication write.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import type {
  ExternalLinkDestinationInput,
  ExternalLinkPlacementInput,
} from "@/lib/external-links";
import {
  BUTTONS_PUBLICATION_DELETE_ORDER,
  BUTTONS_PUBLICATION_INSERT_ORDER,
  planButtonsPublication,
  type ButtonsPublicationPlan,
} from "@/lib/homepage-studio/buttons-publication-plan";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";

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

function draft(links?: {
  destinations?: ExternalLinkDestinationInput[];
  placements?: ExternalLinkPlacementInput[];
}) {
  const document = sampleHomepageStudioDocument();
  return {
    schemaVersion: 2 as const,
    content: document.content,
    design: document.design,
    links: {
      destinations: links?.destinations ?? [destination()],
      placements: links?.placements ?? [placement()],
    },
  };
}

function planned(value: unknown): ButtonsPublicationPlan {
  const result = planButtonsPublication(value);
  if (!result.ok) {
    throw new Error(`${result.reason} ${result.issues.join("; ")}`);
  }
  return result.plan;
}

function rejected(value: unknown): { reason: string; issues: string[] } {
  const result = planButtonsPublication(value);
  assert.equal(result.ok, false);
  if (result.ok) throw new Error("expected rejection");
  return result;
}

function deepFreeze(value: unknown): void {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const nested of Object.values(value)) deepFreeze(nested);
}

describe("buttons publication planner", () => {
  it("A. plans one destination and one placement without document fields", () => {
    const plan = planned(
      draft({
        destinations: [destination({ url: "  https://portal.example/nicole  " })],
      }),
    );
    assert.equal(plan.schemaVersion, 2);
    assert.deepEqual(plan.destinations, [
      {
        id: "portal",
        url: "https://portal.example/nicole",
        purpose: "resource",
        enabled: true,
      },
    ]);
    assert.equal(plan.placements.length, 1);
    assert.equal(plan.placements[0]?.label, "Open the portal");
    assert.equal(plan.surfaces[0]?.surface, "hero");
    assert.equal(plan.surfaces[0]?.visiblePlacementCount, 1);
    assert.equal(plan.surfaces[0]?.intentionallyEmpty, false);
    assert.deepEqual(plan.omittedUnreferencedDestinationIds, []);
    assert.equal("content" in plan, false);
    assert.equal("design" in plan, false);
    assert.equal("generation" in plan, false);
    assert.deepEqual(plan.replacement.deleteOrder, ["placements", "destinations"]);
    assert.deepEqual(plan.replacement.insertOrder, ["destinations", "placements"]);
    assert.equal(plan.replacement.deleteOrder, BUTTONS_PUBLICATION_DELETE_ORDER);
    assert.equal(plan.replacement.insertOrder, BUTTONS_PUBLICATION_INSERT_ORDER);
  });

  it("B. groups several surfaces and keeps the unused surface empty", () => {
    const plan = planned(
      draft({
        destinations: [destination(), destination({ id: "article-desk", purpose: "booking" })],
        placements: [
          placement(),
          placement({
            id: "article-desk-article",
            linkId: "article-desk",
            surface: "article",
            label: "Book a consultation",
            sortOrder: 0,
            emphasis: "primary",
          }),
        ],
      }),
    );
    assert.deepEqual(
      plan.surfaces.map((surface) => surface.surface),
      ["hero", "contact", "article"],
    );
    assert.equal(plan.surfaces[0]?.intentionallyEmpty, false);
    assert.equal(plan.surfaces[1]?.intentionallyEmpty, true);
    assert.equal(plan.surfaces[1]?.placements.length, 0);
    assert.equal(plan.surfaces[2]?.placements[0]?.linkId, "article-desk");
    assert.deepEqual(
      plan.placements.map((item) => item.surface),
      ["hero", "article"],
    );
  });

  it("C. keeps one destination when several placements share it", () => {
    const plan = planned(
      draft({
        placements: [
          placement({ emphasis: "primary" }),
          placement({
            id: "portal-contact",
            surface: "contact",
            label: "Contact portal",
            sortOrder: 1,
            emphasis: "secondary",
          }),
        ],
      }),
    );
    assert.equal(plan.destinations.length, 1);
    assert.equal(plan.destinations[0]?.id, "portal");
    assert.deepEqual(
      plan.placements.map((item) => item.linkId),
      ["portal", "portal"],
    );
  });

  it("D. orders placements by surface, then sortOrder, then id", () => {
    const plan = planned(
      draft({
        destinations: [destination({ id: "desk" })],
        placements: [
          placement({
            id: "desk-hero-late",
            linkId: "desk",
            label: "Later",
            sortOrder: 5,
            emphasis: "secondary",
          }),
          placement({
            id: "desk-contact",
            linkId: "desk",
            surface: "contact",
            label: "Contact",
            sortOrder: 0,
            emphasis: "primary",
          }),
          placement({
            id: "desk-hero-early",
            linkId: "desk",
            label: "Earlier",
            sortOrder: 1,
            emphasis: "primary",
          }),
        ],
      }),
    );
    assert.deepEqual(
      plan.placements.map((item) => item.id),
      ["desk-hero-early", "desk-hero-late", "desk-contact"],
    );
    assert.deepEqual(
      plan.surfaces[0]?.placements.map((item) => item.sortOrder),
      [1, 5],
    );
  });

  it("E. ignores destination and placement insertion order", () => {
    const first = planned(
      draft({
        destinations: [
          destination({ id: "zeta", url: "https://zeta.example/a" }),
          destination({ id: "alpha", url: "https://alpha.example/a" }),
        ],
        placements: [
          placement({
            id: "zeta-contact",
            linkId: "zeta",
            surface: "contact",
            label: "Zeta",
            sortOrder: 4,
            emphasis: "secondary",
          }),
          placement({
            id: "alpha-hero",
            linkId: "alpha",
            label: "Alpha",
            sortOrder: 2,
          }),
        ],
      }),
    );
    const second = planned(
      draft({
        destinations: [
          destination({ id: "alpha", url: "https://alpha.example/a" }),
          destination({ id: "zeta", url: "https://zeta.example/a" }),
        ],
        placements: [
          placement({
            id: "alpha-hero",
            linkId: "alpha",
            label: "Alpha",
            sortOrder: 2,
          }),
          placement({
            id: "zeta-contact",
            linkId: "zeta",
            surface: "contact",
            label: "Zeta",
            sortOrder: 4,
            emphasis: "secondary",
          }),
        ],
      }),
    );
    assert.deepEqual(first, second);
    assert.deepEqual(
      first.destinations.map((item) => item.id),
      ["alpha", "zeta"],
    );
  });

  it("F. rejects an invalid URL and does not return a plan", () => {
    const result = rejected(draft({ destinations: [destination({ url: "javascript:alert(1)" })] }));
    assert.match(`${result.reason}\n${result.issues.join("\n")}`, /http or https/i);
  });

  it("G. rejects duplicate destination ids", () => {
    const result = rejected(
      draft({
        destinations: [destination(), destination({ url: "https://other.example/a" })],
      }),
    );
    assert.match(result.issues.join("\n"), /already used/i);
  });

  it("H. rejects a placement whose destination is missing", () => {
    const result = rejected(
      draft({ placements: [placement({ linkId: "missing-desk" })] }),
    );
    assert.match(result.issues.join("\n"), /missing-desk/);
    assert.match(result.issues.join("\n"), /not in this set/i);
  });

  it("I. rejects an unsupported surface", () => {
    const result = rejected(draft({ placements: [placement({ surface: "footer" })] }));
    assert.match(result.issues.join("\n"), /footer/);
    assert.match(result.issues.join("\n"), /not supported/i);
  });

  it("J. rejects an unsupported emphasis", () => {
    const result = rejected(draft({ placements: [placement({ emphasis: "tertiary" })] }));
    assert.match(result.issues.join("\n"), /tertiary/);
  });

  it("K. rejects a label that is not plain text", () => {
    const result = rejected(draft({ placements: [placement({ label: "<b>Book</b>" })] }));
    assert.match(result.issues.join("\n"), /plain text/i);
  });

  it("L. rejects an order outside the whole-number range", () => {
    const negative = rejected(draft({ placements: [placement({ sortOrder: -1 })] }));
    const fraction = rejected(draft({ placements: [placement({ sortOrder: 1.5 })] }));
    const tooLarge = rejected(draft({ placements: [placement({ sortOrder: 10_001 })] }));
    for (const result of [negative, fraction, tooLarge]) {
      assert.match(result.issues.join("\n"), /whole number/i);
    }
  });

  it("M. rejects a surface that exceeds its visible cap", () => {
    const result = rejected(
      draft({
        placements: [0, 1, 2, 3].map((order) =>
          placement({
            id: `portal-hero-${order}`,
            label: `Button ${order}`,
            sortOrder: order,
            emphasis: order === 0 ? "primary" : "secondary",
          }),
        ),
      }),
    );
    assert.match(result.issues.join("\n"), /hero has 4 visible buttons/i);
    assert.match(result.issues.join("\n"), /Nothing was removed/i);
  });

  it("N. keeps a hidden placement and marks that surface empty for display", () => {
    const plan = planned(draft({ placements: [placement({ visible: false })] }));
    assert.equal(plan.placements[0]?.visible, false);
    assert.equal(plan.destinations[0]?.enabled, true);
    assert.equal(plan.surfaces[0]?.visiblePlacementCount, 0);
    assert.equal(plan.surfaces[0]?.intentionallyEmpty, true);
    assert.equal(plan.surfaces[0]?.placements.length, 1);
  });

  it("O. keeps a disabled destination and does not count its placements as visible", () => {
    const plan = planned(
      draft({
        destinations: [destination({ enabled: false })],
        placements: [placement({ visible: true })],
      }),
    );
    assert.equal(plan.destinations[0]?.enabled, false);
    assert.equal(plan.placements.length, 1);
    assert.equal(plan.surfaces[0]?.visiblePlacementCount, 0);
    assert.equal(plan.surfaces[0]?.intentionallyEmpty, true);
  });

  it("P. accepts a draft with no destinations and no placements", () => {
    const plan = planned(draft({ destinations: [], placements: [] }));
    assert.deepEqual(plan.destinations, []);
    assert.deepEqual(plan.placements, []);
    assert.deepEqual(plan.omittedUnreferencedDestinationIds, []);
    assert.equal(
      plan.surfaces.every((surface) => surface.intentionallyEmpty && surface.placements.length === 0),
      true,
    );
  });

  it("Q. marks only the surfaces with nothing visible as intentionally empty", () => {
    const plan = planned(
      draft({
        placements: [
          placement({ visible: false }),
          placement({
            id: "portal-contact",
            surface: "contact",
            label: "Contact portal",
            sortOrder: 0,
            emphasis: "secondary",
            visible: true,
          }),
        ],
      }),
    );
    assert.equal(plan.surfaces[0]?.intentionallyEmpty, true);
    assert.equal(plan.surfaces[1]?.intentionallyEmpty, false);
    assert.equal(plan.surfaces[2]?.intentionallyEmpty, true);
    assert.equal(plan.surfaces[2]?.placements.length, 0);
  });

  it("R. does not mutate the input", () => {
    const input = draft();
    const before = structuredClone(input);
    deepFreeze(input);
    const plan = planned(input);
    assert.deepEqual(input, before);
    assert.equal(plan.destinations[0]?.id, "portal");
  });

  it("S. returns the same plan on a second call", () => {
    const input = draft({
      destinations: [
        destination({ id: "b-desk", url: "https://b.example/a" }),
        destination({ id: "a-desk", url: "https://a.example/a" }),
      ],
      placements: [
        placement({ id: "b-hero", linkId: "b-desk", label: "B", sortOrder: 3, emphasis: "secondary" }),
        placement({ id: "a-hero", linkId: "a-desk", label: "A", sortOrder: 1 }),
      ],
    });
    assert.deepEqual(planButtonsPublication(input), planButtonsPublication(input));
  });

  it("T. rejects a document that is not version 2", () => {
    const version1 = rejected(sampleHomepageStudioDocument());
    assert.match(version1.reason, /schemaVersion 2/);
    assert.match(version1.reason, /not converted/);
    const version3 = rejected({ ...draft(), schemaVersion: 3 });
    assert.match(version3.reason, /schemaVersion 2/);
  });

  it("U. rejects malformed documents and unknown fields", () => {
    for (const value of [null, [], "draft", 2]) {
      const result = rejected(value);
      assert.match(result.reason, /object/i);
    }
    const missingLinks = rejected({
      schemaVersion: 2,
      content: sampleHomepageStudioDocument().content,
      design: sampleHomepageStudioDocument().design,
    });
    assert.ok(missingLinks.issues.length > 0);
    const extra = rejected({
      ...draft(),
      links: { ...draft().links, note: "not a link field" },
    });
    assert.match(extra.issues.join("\n"), /note/);
  });

  it("V. omits unreferenced destinations and sorts their ids", () => {
    const plan = planned(
      draft({
        destinations: [
          destination({ id: "zeta-unused", url: "https://zeta.example/a" }),
          destination({ id: "alpha-unused", url: "https://alpha.example/a" }),
          destination({ id: "used", url: "https://used.example/a" }),
        ],
        placements: [
          placement({
            id: "used-hero",
            linkId: "used",
            label: "Used",
          }),
        ],
      }),
    );
    assert.deepEqual(
      plan.destinations.map((item) => item.id),
      ["used"],
    );
    assert.deepEqual(plan.omittedUnreferencedDestinationIds, ["alpha-unused", "zeta-unused"]);
  });

  it("W. rejects duplicate labels, duplicate order, duplicate ids, and two primaries", () => {
    const sameLabel = rejected(
      draft({
        placements: [
          placement({ id: "portal-hero-a", label: "Open", sortOrder: 0, emphasis: "primary" }),
          placement({ id: "portal-hero-b", label: "Open", sortOrder: 1, emphasis: "secondary" }),
        ],
      }),
    );
    assert.match(sameLabel.issues.join("\n"), /already has the label/i);

    const sameOrder = rejected(
      draft({
        placements: [
          placement({ id: "portal-hero-a", label: "First", sortOrder: 2, emphasis: "primary" }),
          placement({ id: "portal-hero-b", label: "Second", sortOrder: 2, emphasis: "secondary" }),
        ],
      }),
    );
    assert.match(sameOrder.issues.join("\n"), /display order 2/i);

    const samePlacementId = rejected(
      draft({
        placements: [
          placement({ id: "same", label: "First", sortOrder: 0, emphasis: "primary" }),
          placement({
            id: "same",
            surface: "contact",
            label: "Second",
            sortOrder: 0,
            emphasis: "secondary",
          }),
        ],
      }),
    );
    assert.match(samePlacementId.issues.join("\n"), /already used/i);

    const twoPrimaries = rejected(
      draft({
        placements: [
          placement({ id: "portal-hero-a", label: "First", sortOrder: 0, emphasis: "primary" }),
          placement({
            id: "portal-hero-b",
            label: "Second",
            sortOrder: 1,
            emphasis: "primary",
            visible: false,
          }),
        ],
      }),
    );
    assert.match(twoPrimaries.issues.join("\n"), /primary buttons/i);

    const sharedId = rejected(
      draft({
        destinations: [destination({ id: "shared-id" })],
        placements: [placement({ id: "shared-id", linkId: "shared-id" })],
      }),
    );
    assert.match(sharedId.issues.join("\n"), /both a destination and a placement/i);
  });

  it("does not reach a database, clock, network, or audit writer", () => {
    const source = fs.readFileSync(
      path.join(path.resolve(__dirname, "..", ".."), "lib/homepage-studio/buttons-publication-plan.ts"),
      "utf8",
    );
    assert.doesNotMatch(source, /prisma|process\.env|Date\.|Math\.random|fetch\(|console\.|writeAuditLog/);
    assert.doesNotMatch(source, /from ["']@\/lib\/actions/);
    assert.doesNotMatch(source, /practitionerProfile|siteDesignState|homepageCanonicalEpoch/i);
  });
});
