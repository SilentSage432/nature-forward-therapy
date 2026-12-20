/**
 * NFT-STUDIO-009-H6-L — unit command environment.
 * No database connection. Remote-shaped URLs are synthetic.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { describe, it } from "node:test";
import {
  HOMEPAGE_STUDIO_UNIT_FILES,
  homepageStudioUnitEnv,
} from "@/lib/homepage-studio/unit-command";

const REMOTE = "postgresql://unit-test@192.0.2.1:5432/not-a-real-database";

describe("homepage studio unit command", () => {
  it("clears inherited database URLs, including an empty parent", () => {
    const cleared = homepageStudioUnitEnv({
      DATABASE_URL: REMOTE,
      DIRECT_URL: REMOTE,
      HOMEPAGE_STUDIO_TEST_DATABASE_URL: REMOTE,
      SITE_DESIGN_TEST_DATABASE_URL: REMOTE,
      PGHOST: "192.0.2.1",
      PGDATABASE: "not-a-real-database",
      PATH: "/usr/bin",
    });
    assert.equal(cleared.DATABASE_URL, "");
    assert.equal(cleared.DIRECT_URL, "");
    assert.equal(cleared.HOMEPAGE_STUDIO_TEST_DATABASE_URL, undefined);
    assert.equal(cleared.SITE_DESIGN_TEST_DATABASE_URL, undefined);
    assert.equal(cleared.PGHOST, undefined);
    assert.equal(cleared.PGDATABASE, undefined);
    assert.equal(cleared.PATH, "/usr/bin");
    assert.equal(JSON.stringify(cleared).includes("192.0.2.1"), false);

    const absent = homepageStudioUnitEnv({});
    assert.equal(absent.DATABASE_URL, "");
    assert.equal(absent.DIRECT_URL, "");
  });

  it("keeps the unit file list and leaves the suite gate in place", () => {
    assert.ok(HOMEPAGE_STUDIO_UNIT_FILES.includes("lib/homepage-studio/**/*.test.ts"));
    assert.ok(HOMEPAGE_STUDIO_UNIT_FILES.includes("lib/published-button-recovery.test.ts"));
    const runner = fs.readFileSync("scripts/run-homepage-studio-unit.ts", "utf8");
    const suite = fs.readFileSync("scripts/nft-studio-009-h6i-run-suite.ts", "utf8");
    assert.match(runner, /homepageStudioUnitEnv\(process\.env\)/);
    assert.equal(runner.includes("nft_studio_009_h6i_suite"), false);
    assert.match(suite, /assertStudioSuiteDatabaseEnvironment/);
    assert.match(suite, /pg_try_advisory_lock/);
    assert.match(suite, /published-button-recovery\.postgres\.integration\.test\.ts/);
    assert.equal(suite.includes("nft_h53_integration_test"), false);
  });
});
