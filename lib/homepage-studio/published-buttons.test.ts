/**
 * NFT-STUDIO-009-H6-E — published button reader, without a database.
 * The interpreter tests are the contract. The disposable PostgreSQL file
 * proves the same decisions against committed rows.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  interpretPublishedButtonSnapshot,
  readPublishedButtons,
  type PublishedButtonSnapshot,
  type PublishedButtonsRead,
} from "@/lib/homepage-studio/published-buttons";

const root = path.resolve(import.meta.dirname, "../..");

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

function snapshot(overrides: Partial<PublishedButtonSnapshot> = {}): PublishedButtonSnapshot {
  return {
    workspaceCount: 1,
    generation: 0,
    profileCount: 1,
    headwayUrl: "https://example.com/headway",
    psychologyTodayUrl: "https://example.com/psychology-today",
    destinations: [],
    placements: [],
    ...overrides,
  };
}

function ready(result: PublishedButtonsRead) {
  if (result.status !== "ready") throw new Error(result.reason);
  return result;
}

function labels(result: PublishedButtonsRead): string[] {
  if (result.status !== "ready") return [];
  return result.surfaces.flatMap((surface) => surface.buttons.map((button) => button.label));
}

describe("published button interpreter", () => {
  it("A. generation 0 uses the legacy labels and ignores stored link rows", () => {
    const result = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          destinations: [{ id: "studio", url: "https://example.com/h6e-studio-marker", enabled: true }],
          placements: [
            {
              id: "studio-hero",
              linkId: "studio",
              surface: "hero",
              label: "Studio only",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
        }),
      ),
    );
    assert.equal(result.source, "LEGACY");
    assert.equal(result.generation, 0);
    assert.deepEqual(labels(result), [
      "Book via Headway",
      "View Psychology Today Profile",
      "Psychology Today",
      "Headway",
      "Book a Consultation on Headway",
    ]);
    assert.equal(JSON.stringify(result).includes("h6e-studio-marker"), false);
    assert.equal(JSON.stringify(result).includes("Studio only"), false);
    assert.deepEqual(
      result.surfaces.map((surface) => surface.surface),
      ["hero", "contact", "article"],
    );
    assert.equal(result.surfaces[1]?.buttons[0]?.label, "Psychology Today");
    assert.equal(result.surfaces[1]?.buttons[0]?.sortOrder, 0);
    assert.equal(result.surfaces[1]?.buttons[1]?.label, "Headway");
    assert.equal(result.surfaces[0]?.buttons[0]?.emphasis, "primary");
    assert.equal(result.surfaces[0]?.buttons[1]?.emphasis, "secondary");
    assert.equal(result.surfaces[0]?.buttons[0]?.openInNewTab, true);
    assert.equal(result.surfaces[0]?.buttons[0]?.rel, "noopener noreferrer");
  });

  it("G. an invalid or missing legacy URL is omitted and the other button remains", () => {
    const invalidHeadway = ready(
      interpretPublishedButtonSnapshot(snapshot({ headwayUrl: "not a url" })),
    );
    assert.equal(invalidHeadway.source, "LEGACY");
    assert.deepEqual(labels(invalidHeadway), [
      "View Psychology Today Profile",
      "Psychology Today",
    ]);
    assert.equal(JSON.stringify(invalidHeadway).includes("not a url"), false);

    const missingHeadway = ready(
      interpretPublishedButtonSnapshot(snapshot({ headwayUrl: "" })),
    );
    assert.equal(missingHeadway.surfaces[2]?.buttons.length, 0);

    const missingPsychologyToday = ready(
      interpretPublishedButtonSnapshot(snapshot({ psychologyTodayUrl: "" })),
    );
    assert.equal(missingPsychologyToday.source, "LEGACY");
    assert.deepEqual(labels(missingPsychologyToday), [
      "Book via Headway",
      "Headway",
      "Book a Consultation on Headway",
    ]);
  });

  it("E and F. a missing workspace or an invalid generation does not become legacy", () => {
    const missing = interpretPublishedButtonSnapshot(
      snapshot({ workspaceCount: 0, generation: null, headwayUrl: "https://example.com/headway" }),
    );
    assert.equal(missing.status, "unavailable");
    if (missing.status === "unavailable") assert.equal(missing.reason, "workspace-missing");
    assert.equal(JSON.stringify(missing).includes("Book via Headway"), false);

    for (const generation of [-1, 1.5, 2_147_483_648, Number.NaN]) {
      const invalid = interpretPublishedButtonSnapshot(snapshot({ generation }));
      assert.equal(invalid.status, "unavailable");
      if (invalid.status === "unavailable") assert.equal(invalid.reason, "generation-invalid");
      assert.equal("surfaces" in invalid, false);
    }

    const ambiguous = interpretPublishedButtonSnapshot(snapshot({ workspaceCount: 2 }));
    assert.equal(ambiguous.status, "unavailable");
    if (ambiguous.status === "unavailable") assert.equal(ambiguous.reason, "workspace-ambiguous");
  });

  it("B, C, D, and X. a positive generation reads the committed rows, including none", () => {
    const first = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 1,
          destinations: [{ id: "one", url: "https://example.com/one", enabled: true }],
          placements: [
            {
              id: "one-hero",
              linkId: "one",
              surface: "hero",
              label: "First",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
        }),
      ),
    );
    assert.equal(first.source, "STUDIO");
    assert.equal(first.generation, 1);
    assert.deepEqual(labels(first), ["First"]);

    const second = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 2,
          destinations: [{ id: "two", url: "https://example.com/two", enabled: true }],
          placements: [
            {
              id: "two-hero",
              linkId: "two",
              surface: "hero",
              label: "Second",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
        }),
      ),
    );
    assert.equal(second.generation, 2);
    assert.deepEqual(labels(second), ["Second"]);

    const empty = ready(interpretPublishedButtonSnapshot(snapshot({ generation: 3 })));
    assert.equal(empty.source, "STUDIO");
    assert.deepEqual(labels(empty), []);
    assert.deepEqual(
      empty.surfaces.map((surface) => surface.renderable),
      [true, true, true],
    );
    assert.deepEqual(empty.diagnostics, []);
  });

  it("H, I, J, K, L, M, N, and O. studio visibility, order, and empty surfaces", () => {
    const mixed = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 1,
          destinations: [
            { id: "good", url: "https://example.com/good", enabled: true },
            { id: "bad", url: "http://example.com:99999", enabled: true },
            { id: "off", url: "https://example.com/off", enabled: false },
            { id: "shared", url: "https://example.com/shared", enabled: true },
          ],
          placements: [
            {
              id: "hero-late",
              linkId: "shared",
              surface: "hero",
              label: "Later",
              sortOrder: 2,
              visible: true,
              emphasis: "secondary",
            },
            {
              id: "hero-early",
              linkId: "good",
              surface: "hero",
              label: "Earlier",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
            {
              id: "hero-hidden",
              linkId: "good",
              surface: "hero",
              label: "Hidden",
              sortOrder: 1,
              visible: false,
              emphasis: "secondary",
            },
            {
              id: "hero-bad",
              linkId: "bad",
              surface: "hero",
              label: "Broken",
              sortOrder: 3,
              visible: true,
              emphasis: "secondary",
            },
            {
              id: "contact-off",
              linkId: "off",
              surface: "contact",
              label: "Disabled",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
            {
              id: "contact-shared",
              linkId: "shared",
              surface: "contact",
              label: "Shared",
              sortOrder: 1,
              visible: true,
              emphasis: "secondary",
            },
          ],
        }),
      ),
    );

    assert.deepEqual(labels(mixed), ["Earlier", "Later", "Shared"]);
    assert.deepEqual(mixed.diagnostics, ["INVALID_URL"]);
    assert.equal(JSON.stringify(mixed).includes("99999"), false);
    assert.equal(mixed.surfaces[0]?.buttons[0]?.sortOrder, 0);
    assert.equal(mixed.surfaces[0]?.buttons[1]?.sortOrder, 2);
    assert.equal(mixed.surfaces[0]?.buttons[1]?.destinationId, "shared");
    assert.equal(mixed.surfaces[1]?.buttons[0]?.destinationId, "shared");
    assert.equal(mixed.surfaces[0]?.buttons[1]?.href, mixed.surfaces[1]?.buttons[0]?.href);
    assert.equal(mixed.surfaces[2]?.buttons.length, 0);
    assert.equal(mixed.surfaces[2]?.renderable, true);
    assert.equal(mixed.surfaces[1]?.renderable, true);
  });

  it("P, Q, R, and S. malformed studio rows are not rendered and do not fall back", () => {
    const dangling = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 4,
          placements: [
            {
              id: "missing",
              linkId: "gone",
              surface: "hero",
              label: "Missing",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
            {
              id: "kept",
              linkId: "kept",
              surface: "contact",
              label: "Kept",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
          destinations: [{ id: "kept", url: "https://example.com/kept", enabled: true }],
        }),
      ),
    );
    assert.equal(dangling.source, "STUDIO");
    assert.deepEqual(labels(dangling), ["Kept"]);
    assert.deepEqual(dangling.diagnostics, ["MISSING_DESTINATION"]);

    const emphasis = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 4,
          destinations: [{ id: "odd", url: "https://example.com/odd", enabled: true }],
          placements: [
            {
              id: "odd-hero",
              linkId: "odd",
              surface: "hero",
              label: "Odd",
              sortOrder: 0,
              visible: true,
              emphasis: "tertiary",
            },
          ],
        }),
      ),
    );
    assert.deepEqual(labels(emphasis), []);
    assert.deepEqual(emphasis.diagnostics, ["INVALID_EMPHASIS"]);
    assert.equal(emphasis.surfaces[0]?.renderable, true);

    const surface = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 4,
          destinations: [{ id: "footer", url: "https://example.com/footer", enabled: true }],
          placements: [
            {
              id: "footer",
              linkId: "footer",
              surface: "footer",
              label: "Footer",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
          ],
        }),
      ),
    );
    assert.deepEqual(labels(surface), []);
    assert.deepEqual(surface.diagnostics, ["INVALID_SURFACE"]);
    assert.deepEqual(
      surface.surfaces.map((item) => item.renderable),
      [true, true, true],
    );

    const capped = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 4,
          destinations: [0, 1, 2, 3].map((index) => ({
            id: `cap-${index}`,
            url: `https://example.com/h6e-cap-${index}`,
            enabled: true,
          })),
          placements: [0, 1, 2, 3].map((index) => ({
            id: `cap-hero-${index}`,
            linkId: `cap-${index}`,
            surface: "hero",
            label: `Cap ${index}`,
            sortOrder: index,
            visible: true,
            emphasis: index === 0 ? "primary" : "secondary",
          })),
        }),
      ),
    );
    assert.equal(capped.surfaces[0]?.renderable, false);
    assert.deepEqual(capped.surfaces[0]?.buttons, []);
    assert.deepEqual(capped.diagnostics, ["VISIBLE_CAP"]);
    assert.equal(JSON.stringify(capped).includes("h6e-cap-"), false);
    assert.equal(capped.source, "STUDIO");
  });

  it("blanks a surface that has two primaries or two orders instead of choosing one", () => {
    const primaries = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 5,
          destinations: [{ id: "p", url: "https://example.com/p", enabled: true }],
          placements: [
            {
              id: "p-a",
              linkId: "p",
              surface: "hero",
              label: "A",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
            {
              id: "p-b",
              linkId: "p",
              surface: "hero",
              label: "B",
              sortOrder: 1,
              visible: false,
              emphasis: "primary",
            },
          ],
        }),
      ),
    );
    assert.equal(primaries.surfaces[0]?.renderable, false);
    assert.deepEqual(primaries.surfaces[0]?.buttons, []);
    assert.deepEqual(primaries.diagnostics, ["DUPLICATE_PRIMARY"]);

    const orders = ready(
      interpretPublishedButtonSnapshot(
        snapshot({
          generation: 5,
          destinations: [{ id: "o", url: "https://example.com/o", enabled: true }],
          placements: [
            {
              id: "o-a",
              linkId: "o",
              surface: "article",
              label: "A",
              sortOrder: 0,
              visible: true,
              emphasis: "primary",
            },
            {
              id: "o-b",
              linkId: "o",
              surface: "article",
              label: "B",
              sortOrder: 0,
              visible: true,
              emphasis: "secondary",
            },
          ],
        }),
      ),
    );
    assert.equal(orders.surfaces[2]?.renderable, false);
    assert.deepEqual(orders.diagnostics, ["DUPLICATE_ORDER"]);
  });

  it("Z. ready and unavailable results keep a stable key set", () => {
    const published = ready(interpretPublishedButtonSnapshot(snapshot({ generation: 1 })));
    assert.deepEqual(Object.keys(published).sort(), [
      "diagnostics",
      "generation",
      "snapshot",
      "source",
      "status",
      "surfaces",
    ]);
    const button = ready(interpretPublishedButtonSnapshot(snapshot())).surfaces[0]?.buttons[0];
    assert.ok(button);
    assert.deepEqual(Object.keys(button).sort(), [
      "destinationId",
      "emphasis",
      "href",
      "id",
      "label",
      "openInNewTab",
      "rel",
      "sortOrder",
      "surface",
      "visible",
    ]);
    const missing = interpretPublishedButtonSnapshot(snapshot({ workspaceCount: 0, generation: null }));
    assert.deepEqual(Object.keys(missing).sort(), ["reason", "snapshot", "status"]);
  });

  it("a profile row with no usable URLs is legacy and empty, without claiming the profile is missing", () => {
    const result = ready(
      interpretPublishedButtonSnapshot(snapshot({ headwayUrl: "not a url", psychologyTodayUrl: " " })),
    );
    assert.equal(result.source, "LEGACY");
    assert.deepEqual(labels(result), []);
    assert.deepEqual(result.diagnostics, []);

    const absent = ready(interpretPublishedButtonSnapshot(snapshot({ profileCount: 0, generation: 0 })));
    assert.deepEqual(absent.diagnostics, ["PROFILE_MISSING"]);
    assert.deepEqual(labels(absent), []);
  });
});

describe("published button reader boundary", () => {
  it("U. the module does not write, read a draft, or publish", () => {
    const source = fs.readFileSync(
      path.join(root, "lib/homepage-studio/published-buttons.ts"),
      "utf8",
    );
    assert.equal(source.match(/await client\.\$queryRaw/g)?.length, 1);
    assert.equal(source.includes("$transaction"), false);
    assert.equal(source.includes("$executeRaw"), false);
    assert.equal(source.includes("draftJson"), false);
    assert.equal(source.includes("use server"), false);
    assert.doesNotMatch(source, /HOMEPAGE_CANONICAL_EPOCH_WRITES|HOMEPAGE_STUDIO_PUBLISH/);
  });

  it("is not imported by the app, public components, or server actions", () => {
    const files = [
      ...walk(path.join(root, "app")),
      ...walk(path.join(root, "components")),
      ...walk(path.join(root, "lib/actions")),
    ];
    const importers = files.filter((file) => fs.readFileSync(file, "utf8").includes("published-buttons"));
    assert.deepEqual(importers, []);
  });

  it("fails closed when the single-statement payload cannot be read", async () => {
    const unreadable = await readPublishedButtons({
      async $queryRaw() {
        return [
          {
            workspaceCount: 1,
            generation: 1,
            profileCount: 1,
            headwayUrl: "https://example.com/headway",
            psychologyTodayUrl: "https://example.com/psychology-today",
            destinations: [{ id: "bad", url: "https://example.com/bad", enabled: "yes" }],
            placements: [],
          },
        ];
      },
    } as never);
    assert.equal(unreadable.status, "unavailable");
    if (unreadable.status === "unavailable") assert.equal(unreadable.reason, "snapshot-unreadable");
    assert.equal(JSON.stringify(unreadable).includes("Book via Headway"), false);

    const missing = await readPublishedButtons({
      async $queryRaw() {
        return [
          {
            workspaceCount: 0,
            generation: null,
            profileCount: 1,
            headwayUrl: "https://example.com/headway",
            psychologyTodayUrl: "https://example.com/psychology-today",
            destinations: [],
            placements: [],
          },
        ];
      },
    } as never);
    assert.equal(missing.status, "unavailable");
    if (missing.status === "unavailable") assert.equal(missing.reason, "workspace-missing");
  });
});
