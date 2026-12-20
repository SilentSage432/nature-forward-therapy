/**
 * NFT-STUDIO-009-H5.6-G — version-aware draft boundary.
 * Database behavior is covered by the disposable PostgreSQL file.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { parseHomepageStudioDocumentV2 } from "@/lib/homepage-studio/document-version";
import { sampleHomepageStudioDocument } from "@/lib/homepage-studio/test-fixtures";
import {
  loadVersionedHomepageStudioDraft,
  saveVersionedHomepageStudioDraft,
} from "@/lib/homepage-studio/service";

const root = path.resolve(__dirname, "..", "..");

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function sliceExport(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}`);
  assert.ok(start >= 0, name);
  const next = source.indexOf("export async function ", start + 10);
  return source.slice(start, next === -1 ? source.length : next);
}

function version2Document() {
  const document = sampleHomepageStudioDocument();
  return {
    schemaVersion: 2 as const,
    content: document.content,
    design: document.design,
    links: {
      destinations: [
        {
          id: "portal",
          url: "https://portal.example/nicole",
          purpose: "resource",
          enabled: true,
        },
      ],
      placements: [
        {
          id: "portal-hero",
          linkId: "portal",
          surface: "hero",
          label: "Open the portal",
          sortOrder: 0,
          visible: true,
          emphasis: "primary",
        },
      ],
    },
  };
}

describe("Homepage Studio version-aware draft boundary", () => {
  it("rejects a missing actor before reading or writing a draft", async () => {
    const loaded = await loadVersionedHomepageStudioDraft(null);
    assert.equal(loaded.ok, false);
    if (!loaded.ok) assert.equal(loaded.code, "UNAUTHORIZED");

    const saved = await saveVersionedHomepageStudioDraft({
      actor: null,
      document: version2Document(),
      expectedDraftRevision: 0,
      expectedDraftFingerprint: "abc",
    });
    assert.equal(saved.ok, false);
    if (!saved.ok) assert.equal(saved.code, "UNAUTHORIZED");
  });

  it("rejects a version 1 document and a missing fingerprint before opening a transaction", async () => {
    const version1 = await saveVersionedHomepageStudioDraft({
      actor: { id: "h56g-editor", email: "h56g@example.test" },
      document: sampleHomepageStudioDocument(),
      expectedDraftRevision: 0,
      expectedDraftFingerprint: "abc",
    });
    assert.equal(version1.ok, false);
    if (!version1.ok) {
      assert.equal(version1.code, "VERSION_MISMATCH");
      if (version1.code === "VERSION_MISMATCH") {
        assert.equal(version1.requestedSchemaVersion, 1);
      }
    }

    const parsed = parseHomepageStudioDocumentV2(version2Document());
    assert.equal(parsed.ok, true);
    const missingFingerprint = await saveVersionedHomepageStudioDraft({
      actor: { id: "h56g-editor", email: "h56g@example.test" },
      document: version2Document(),
      expectedDraftRevision: 0,
      expectedDraftFingerprint: "  ",
    });
    assert.equal(missingFingerprint.ok, false);
    if (!missingFingerprint.ok) assert.equal(missingFingerprint.code, "STALE_FINGERPRINT");
  });

  it("rejects unknown fields and invalid links before opening a transaction", async () => {
    const actor = { id: "h56g-editor", email: "h56g@example.test" };
    const unknown = await saveVersionedHomepageStudioDraft({
      actor,
      document: { ...version2Document(), extra: true },
      expectedDraftRevision: 0,
      expectedDraftFingerprint: "abc",
    });
    assert.equal(unknown.ok, false);
    if (!unknown.ok) assert.equal(unknown.code, "INVALID_DOCUMENT");

    const invalidLinks = structuredClone(version2Document());
    invalidLinks.links.destinations[0].url = "not a url";
    const rejected = await saveVersionedHomepageStudioDraft({
      actor,
      document: invalidLinks,
      expectedDraftRevision: 0,
      expectedDraftFingerprint: "abc",
    });
    assert.equal(rejected.ok, false);
    if (!rejected.ok) assert.equal(rejected.code, "INVALID_DOCUMENT");
  });

  it("keeps version 2 load and save off public routes and the preview frame", () => {
    const hidden = [
      "lib/homepage-studio/canvas-save-flow.ts",
      "lib/homepage-studio/canvas-state.ts",
      "lib/homepage-studio/preview-protocol.ts",
      "lib/homepage-studio/preview-precedence.ts",
      "lib/homepage-studio/index.ts",
      "components/Hero.tsx",
      "components/Contact.tsx",
      "components/articles/ArticleHeadwayCta.tsx",
    ];
    for (const rel of hidden) {
      const source = read(rel);
      assert.equal(source.includes("loadVersionedHomepageStudioDraft"), false, rel);
      assert.equal(source.includes("saveVersionedHomepageStudioDraft"), false, rel);
    }
    const routes = fs
      .readdirSync(path.join(root, "app"), { recursive: true })
      .map(String)
      .filter((rel) => rel.endsWith("route.ts"));
    for (const rel of routes) {
      const source = read(path.join("app", rel));
      assert.equal(source.includes("loadVersionedHomepageStudioDraft"), false, rel);
      assert.equal(source.includes("saveVersionedHomepageStudioDraft"), false, rel);
    }

    const service = read("lib/homepage-studio/service.ts");
    const version1Load = sliceExport(service, "loadHomepageStudioWorkspace");
    assert.match(version1Load, /mapWorkspaceRow/);
    assert.equal(version1Load.includes("parseHomepageStudioDocumentByVersion"), false);
    const version1Save = sliceExport(service, "saveHomepageStudioDraft");
    assert.ok(
      version1Save.indexOf("isVersion2Draft(current.draftJson)") <
        version1Save.indexOf("updateMany"),
    );
    const reset = sliceExport(service, "resetHomepageStudioDraftFromLive");
    assert.ok(reset.indexOf("isVersion2Draft(current.draftJson)") < reset.indexOf("updateMany"));
    const version2Save = sliceExport(service, "saveVersionedHomepageStudioDraft");
    assert.ok(
      version2Save.indexOf("expectedDraftFingerprint") < version2Save.indexOf("updateMany"),
    );
    assert.equal(version2Save.includes("projectLegacyPublicLinks"), false);
    assert.equal(version2Save.includes("externalLink"), false);
    assert.equal(version2Save.includes("practitionerProfile"), false);
    assert.equal(sliceExport(service, "loadVersionedHomepageStudioDraft").includes("projectLegacyPublicLinks"), false);

    const canvasLoad = read("lib/homepage-studio/canvas-load.ts");
    assert.match(canvasLoad, /loadVersionedHomepageStudioDraft/);
    assert.doesNotMatch(canvasLoad, /saveVersionedHomepageStudioDraft|upgradeHomepageStudioDraftToV2/);
    const actions = read("lib/actions/homepage-studio.ts");
    assert.match(actions, /saveVersionedHomepageStudioDraft/);
    assert.match(actions, /loadVersionedHomepageStudioDraft/);
    assert.match(actions, /upgradeHomepageStudioDraftToV2/);
  });
});
