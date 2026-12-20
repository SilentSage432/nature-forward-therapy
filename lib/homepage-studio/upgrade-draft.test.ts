import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { upgradeHomepageStudioDraftToV2 } from "@/lib/homepage-studio/upgrade-draft";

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

describe("Homepage Studio V1 to V2 upgrade boundary", () => {
  it("rejects a missing actor before touching storage", async () => {
    const result = await upgradeHomepageStudioDraftToV2({
      actor: null,
      expectedDraftRevision: 0,
      expectedDraftFingerprint: "abc",
      expectedHeadwayUrl: "",
      expectedPsychologyTodayUrl: "https://example.test/profile",
    });
    assert.equal(result.ok, false);
    if (!result.ok) assert.equal(result.code, "UNAUTHORIZED");
  });

  it("is mounted only through the canvas server action", () => {
    const actions = read("lib/actions/homepage-studio.ts");
    assert.match(actions, /reviewHomepageStudioDraftUpgrade/);
    assert.match(actions, /upgradeHomepageStudioDraftToV2/);
    const forbidden = [
      "lib/homepage-studio/canvas-load.ts",
      "lib/homepage-studio/canvas-save-flow.ts",
      "lib/homepage-studio/canvas-state.ts",
      "lib/homepage-studio/preview-protocol.ts",
      "lib/homepage-studio/preview-precedence.ts",
      "lib/homepage-studio/index.ts",
      "components/Hero.tsx",
      "components/Contact.tsx",
      "components/articles/ArticleHeadwayCta.tsx",
      "components/admin/studio/CanvasCustomButtons.tsx",
      "components/admin/studio/CanvasPlacementEditor.tsx",
      "components/admin/studio/CanvasButtonsTool.tsx",
      "lib/homepage-studio/destination-edits.ts",
      "components/admin/studio/CanvasDesignWorkspace.tsx",
    ];
    for (const rel of forbidden) {
      assert.equal(read(rel).includes("upgradeHomepageStudioDraftToV2"), false, rel);
      assert.equal(read(rel).includes("upgrade-draft"), false, rel);
    }
    const routes = fs
      .readdirSync(path.join(root, "app"), { recursive: true })
      .map(String)
      .filter((rel) => rel.endsWith("route.ts"));
    for (const rel of routes) {
      assert.equal(read(path.join("app", rel)).includes("upgradeHomepageStudioDraftToV2"), false, rel);
    }
  });

  it("version 1 save and reset refuse a version 2 draft before writing", () => {
    const service = read("lib/homepage-studio/service.ts");
    for (const name of ["saveHomepageStudioDraft", "resetHomepageStudioDraftFromLive"]) {
      const body = sliceExport(service, name);
      const guard = body.indexOf("isVersion2Draft(current.draftJson)");
      const write = body.indexOf("updateMany");
      assert.ok(guard >= 0, name);
      assert.ok(write > guard, name);
    }
    assert.match(service, /code: "DRAFT_UPGRADED"/);
    assert.doesNotMatch(service, /upgradeHomepageStudioDraftToV2/);
  });
});
