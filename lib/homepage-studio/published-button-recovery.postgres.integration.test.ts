/**
 * NFT-STUDIO-009-H6-L — cache recovery does not publish.
 * Runs only when both URLs are the owned suite. It reads counters,
 * calls the cache-only function, and reads them again.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";
import { HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV } from "@/lib/homepage-studio/flags";
import { recoverPublishedButtonCaches } from "@/lib/published-button-recovery";
import {
  STUDIO_SUITE_DATABASE_NAME,
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
} from "@/lib/homepage-studio/test-db-guard";

const databaseUrl = process.env.DATABASE_URL?.trim() || "";
const directUrl = process.env.DIRECT_URL?.trim() || "";

function targeted(): boolean {
  if (!databaseUrl && !directUrl) return false;
  if (!databaseUrl || !directUrl) {
    throw new Error("Refusing studio suite: DATABASE_URL and DIRECT_URL must both be set.");
  }
  const databaseClass = classifyStudioDatabaseUrl(databaseUrl);
  const directClass = classifyStudioDatabaseUrl(directUrl);
  if (databaseClass === "baseline" && directClass === "baseline") return false;
  const identity = assertStudioSuiteDatabaseEnvironment({
    DATABASE_URL: databaseUrl,
    DIRECT_URL: directUrl,
  });
  return identity.host === "127.0.0.1" && identity.port === "5432";
}

const enabled = targeted();

function psql(sql: string): string {
  const env = { ...process.env };
  for (const key of ["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD"]) delete env[key];
  return execFileSync("psql", [databaseUrl, "-X", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql], {
    encoding: "utf8",
    env,
  }).trim();
}

function fingerprint(): string {
  return psql(`
    SELECT current_database()
      || '|' || COALESCE((SELECT "draftRevision"::text || '|' || "buttonPublicationGeneration"::text || '|' || md5("draftJson"::text) FROM "HomepageStudioState"), 'none')
      || '|' || (SELECT epoch::text || '|' || "updatedAt"::text FROM "HomepageCanonicalEpoch" WHERE key = 'default')
      || '|' || (SELECT count(*)::text FROM "AuditLog" WHERE action = 'COMMIT_HOMEPAGE_STUDIO_BUTTONS')
      || '|' || (SELECT count(*)::text FROM "ExternalLink")
      || '|' || (SELECT count(*)::text FROM "ExternalLinkPlacement")
      || '|' || (SELECT count(*)::text FROM "AuditLog")
  `);
}

describe(
  "H6-L published button cache recovery does not publish",
  { skip: !enabled, concurrency: 1 },
  () => {
    it("leaves generation, epoch, audits, links, and the draft unchanged", () => {
      assertStudioSuiteDatabaseEnvironment({ DATABASE_URL: databaseUrl, DIRECT_URL: directUrl });
      const live = psql("SELECT current_database()");
      assert.equal(live, STUDIO_SUITE_DATABASE_NAME);
      const before = fingerprint();
      const previous = process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
      delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
      try {
        const refreshed = recoverPublishedButtonCaches(
          { user: { id: "h6l-editor", email: "h6l-editor@example.test", role: "EDITOR" } },
          () => "requested",
        );
        const failed = recoverPublishedButtonCaches(
          { user: { id: "h6l-editor", email: "h6l-editor@example.test", role: "EDITOR" } },
          () => {
            throw new Error("cache boundary failed");
          },
        );
        assert.equal(refreshed.ok, true);
        assert.equal(failed.ok, false);
      } finally {
        if (previous === undefined) delete process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV];
        else process.env[HOMEPAGE_STUDIO_BUTTONS_PUBLISH_ENV] = previous;
      }
      assert.equal(fingerprint(), before);
    });
  },
);
