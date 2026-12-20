/**
 * NFT-STUDIO-009-H6-I — owned studio suite database gate.
 * No database connection. Proves the destructive suite cannot target the
 * shared baseline, an arbitrary local name, or a remote host.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  H53_DISPOSABLE_DATABASE_NAME,
  STUDIO_SUITE_DATABASE_NAME,
  assertH53ProcessDatabaseEnvironment,
  assertStudioSuiteDatabaseEnvironment,
  classifyStudioDatabaseUrl,
  guardOwnedSuiteMutation,
} from "@/lib/homepage-studio/test-db-guard";

const SUITE = `postgresql://tester@127.0.0.1:5432/${STUDIO_SUITE_DATABASE_NAME}`;
const BASELINE = `postgresql://tester@127.0.0.1:5432/${H53_DISPOSABLE_DATABASE_NAME}`;

describe("owned studio suite database gate", () => {
  it("accepts only the allowlisted suite database on loopback with an explicit port", () => {
    const identity = assertStudioSuiteDatabaseEnvironment({
      DATABASE_URL: SUITE,
      DIRECT_URL: SUITE,
    });
    assert.deepEqual(identity, {
      host: "127.0.0.1",
      port: "5432",
      database: STUDIO_SUITE_DATABASE_NAME,
    });
    assert.equal(classifyStudioDatabaseUrl(SUITE), "suite");
  });

  it("accepts a query string when host, port, and database still match", () => {
    const pooled = `${SUITE}?connection_limit=2&pool_timeout=30`;
    const identity = assertStudioSuiteDatabaseEnvironment({
      DATABASE_URL: pooled,
      DIRECT_URL: SUITE,
    });
    assert.equal(identity.database, STUDIO_SUITE_DATABASE_NAME);
    assert.equal(identity.port, "5432");
  });

  it("refuses the shared baseline even though that database is local and disposable", () => {
    assert.equal(classifyStudioDatabaseUrl(BASELINE), "baseline");
    assert.throws(
      () =>
        assertStudioSuiteDatabaseEnvironment({
          DATABASE_URL: BASELINE,
          DIRECT_URL: BASELINE,
        }),
      /shared baseline/,
    );
    assert.throws(() => guardOwnedSuiteMutation({ DATABASE_URL: BASELINE, DIRECT_URL: BASELINE }), /shared baseline/);
  });

  it("does not treat another localhost name as owned", () => {
    for (const name of [
      "postgres",
      "nft_studio_009_other",
      "nft_studio_004a_local",
      "nft_h53_integration_test_copy",
    ]) {
      const url = `postgresql://tester@127.0.0.1:5432/${name}`;
      assert.throws(() => classifyStudioDatabaseUrl(url), /Refusing/);
    }
  });

  it("refuses remote hosts, hosted providers, and the production project ref", () => {
    const remote = `postgresql://tester@203.0.113.10:5432/${STUDIO_SUITE_DATABASE_NAME}`;
    const hosted = `postgresql://tester@db.example.supabase.co:5432/${STUDIO_SUITE_DATABASE_NAME}`;
    const project = `postgresql://postgres.dbqprchzgfhthpxngemy@127.0.0.1:5432/${STUDIO_SUITE_DATABASE_NAME}`;
    assert.throws(() => classifyStudioDatabaseUrl(remote), /Refusing/);
    assert.throws(() => classifyStudioDatabaseUrl(hosted), /Refusing/);
    assert.throws(() => classifyStudioDatabaseUrl(project), /Refusing/);
  });

  it("refuses a missing port, a missing URL, and mismatched targets", () => {
    assert.equal(classifyStudioDatabaseUrl(""), "unset");
    assert.equal(classifyStudioDatabaseUrl(undefined), "unset");
    assert.throws(
      () => classifyStudioDatabaseUrl(`postgresql://tester@127.0.0.1/${STUDIO_SUITE_DATABASE_NAME}`),
      /explicit port/,
    );
    assert.throws(
      () => assertStudioSuiteDatabaseEnvironment({ DATABASE_URL: SUITE }),
      /both be explicitly overridden/,
    );
    assert.throws(
      () =>
        assertStudioSuiteDatabaseEnvironment({
          DATABASE_URL: SUITE,
          DIRECT_URL: SUITE.replace(":5432", ":5433"),
        }),
      /different targets|explicit port|Refusing/,
    );
  });

  it("keeps the shared-baseline gate limited to the original database", () => {
    const identity = assertH53ProcessDatabaseEnvironment({
      DATABASE_URL: BASELINE,
      DIRECT_URL: BASELINE,
    });
    assert.equal(identity.database, H53_DISPOSABLE_DATABASE_NAME);
    assert.throws(
      () =>
        assertH53ProcessDatabaseEnvironment({
          DATABASE_URL: SUITE,
          DIRECT_URL: SUITE,
        }),
      /must be exactly/,
    );
  });

  it("does not echo a password", () => {
    const secret = "s3cr3t-pw-should-never-appear";
    const url = `postgresql://u:${secret}@db.example.supabase.co:5432/postgres`;
    try {
      classifyStudioDatabaseUrl(url);
      assert.fail("expected refusal");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      assert.equal(message.includes(secret), false);
      assert.equal(message.includes("u:"), false);
    }
  });
});
