/**
 * NFT-STUDIO-009-H6-D — writer boundary. No database.
 * The writer is not a server action, route, or public renderer.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { commitButtonsPublication } from "@/lib/homepage-studio/buttons-publication-writer";

const root = path.resolve(__dirname, "..", "..");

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

describe("buttons publication writer boundary", () => {
  it("rejects a missing actor before opening a transaction", async () => {
    const missing = await commitButtonsPublication({
      actor: { id: "", email: "editor@example.test" },
      workspaceKey: "default",
      expectedDraftRevision: 0,
      expectedCanonicalEpoch: 0,
      expectedGeneration: 0,
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.code, "ACTOR_REQUIRED");

    const wrongKey = await commitButtonsPublication({
      actor: { id: "h6d-writer", email: "h6d@example.test" },
      workspaceKey: "other",
      expectedDraftRevision: 0,
      expectedCanonicalEpoch: 0,
      expectedGeneration: 0,
    });
    assert.equal(wrongKey.ok, false);
    if (!wrongKey.ok) assert.equal(wrongKey.code, "WORKSPACE_KEY");
  });

  it("is not imported by the app, public components, or server actions", () => {
    const files = [
      ...walk(path.join(root, "app")),
      ...walk(path.join(root, "components")),
      ...walk(path.join(root, "lib/actions")),
    ];
    const importers = files.filter((file) =>
      fs.readFileSync(file, "utf8").includes("buttons-publication-writer"),
    );
    assert.deepEqual(importers, []);
  });

  it("does not turn on epoch writes or full-document publication", () => {
    const source = fs.readFileSync(
      path.join(root, "lib/homepage-studio/buttons-publication-writer.ts"),
      "utf8",
    );
    assert.doesNotMatch(source, /HOMEPAGE_CANONICAL_EPOCH_WRITES|HOMEPAGE_STUDIO_PUBLISH|isHomepageStudioPublishEnabled/);
    assert.doesNotMatch(source, /publishedRevision|lastPublishedDocumentJson|practitionerProfile|siteDesignState/);
    assert.match(source, /pg_advisory_xact_lock|acquireHomepageCanonicalEpochLock/);
    assert.match(source, /bumpHomepageCanonicalEpoch/);
    assert.match(source, /writeAuditLogTx/);
  });
});
