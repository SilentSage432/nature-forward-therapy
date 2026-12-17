/**
 * NFT-STUDIO-009-H5.3 — static publication-boundary checks (no database).
 *
 * H5.3 does NOT authorize unified publication. These checks fail loudly if a
 * publish endpoint, publish-flag consumer, or public-site write ever appears
 * on the private draft path.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const root = path.resolve(__dirname, "..", "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function read(rel: string): string {
  return stripComments(fs.readFileSync(path.join(root, rel), "utf8"));
}

/** Source of each `tx.<model>.<op>(...)` call, via parenthesis matching. */
function writeCalls(source: string, model: string): string[] {
  const calls: string[] = [];
  const re = new RegExp(`tx\\.${model}\\.(create|createMany|update|updateMany|upsert)\\(`, "g");
  for (const match of source.matchAll(re)) {
    let depth = 0;
    let i = (match.index ?? 0) + match[0].length - 1;
    const start = i;
    for (; i < source.length; i += 1) {
      if (source[i] === "(") depth += 1;
      if (source[i] === ")" && --depth === 0) break;
    }
    calls.push(source.slice(start, i + 1));
  }
  return calls;
}

describe("H5.3 publication boundary (static)", () => {
  const runtimeFiles = [
    ...walk(path.join(root, "app")),
    ...walk(path.join(root, "lib/actions")),
    ...walk(path.join(root, "components")),
  ].filter((file) => !/\.test\.tsx?$/.test(file));

  it("nothing in app/, lib/actions or components consumes the unified-publish flag or readiness gate", () => {
    const offenders = runtimeFiles.filter((file) => {
      const text = fs.readFileSync(file, "utf8");
      return /HOMEPAGE_STUDIO_PUBLISH|isHomepageStudioPublishEnabled|assertUnifiedHomepageStudioPublishReady/.test(
        text,
      );
    });
    assert.deepEqual(offenders.map((f) => path.relative(root, f)), []);
  });

  it("no Homepage Studio publish route or action exists", () => {
    const routes = walk(path.join(root, "app")).filter((file) =>
      /(^|\/)route\.ts$/.test(file),
    );
    const studioPublishRoutes = routes.filter((file) =>
      /studio.*publish|publish.*studio/i.test(path.relative(root, file)),
    );
    assert.deepEqual(studioPublishRoutes, []);

    const actions = read("lib/actions/homepage-studio.ts");
    assert.doesNotMatch(actions, /export\s+(async\s+)?function\s+\w*publish\w*/i);
    const service = read("lib/homepage-studio/service.ts");
    assert.doesNotMatch(service, /export\s+(async\s+)?function\s+\w*publish\w*/i);
  });

  it("canvas draft actions never write public CMS, published SiteDesign, or public caches", () => {
    const actions = read("lib/actions/homepage-studio.ts");
    for (const forbidden of [
      /revalidate/i,
      /public-cache/,
      /practitionerProfile/,
      /practiceDetail/,
      /\.specialty\b/,
      /\.insurance\b/,
      /siteDesignState/,
      /publishSiteDesign/,
    ]) {
      assert.doesNotMatch(actions, forbidden, `forbidden reference: ${forbidden}`);
    }
  });

  it("draft service never writes published fields or CMS/design tables", () => {
    const service = read("lib/homepage-studio/service.ts");
    const writes = [
      ...service.matchAll(
        /tx\.(\w+)\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g,
      ),
    ].map((m) => `${m[1]}.${m[2]}`);
    for (const write of writes) {
      assert.match(write, /^(homepageStudioState|auditLog)\./, `unexpected write: ${write}`);
    }
    const stateWrites = writeCalls(service, "homepageStudioState");
    assert.ok(stateWrites.length >= 3, "expected create/update calls to inspect");
    for (const call of stateWrites) {
      assert.doesNotMatch(call, /publishedAt|publishedById|publishedByEmail|lastPublishedDocumentJson/);
      assert.doesNotMatch(call, /publishedRevision:\s*(?:[^\s0]|0\d)/);
    }
    assert.equal(writeCalls(service, "homepageStudioVersion").length, 0);
  });
});
