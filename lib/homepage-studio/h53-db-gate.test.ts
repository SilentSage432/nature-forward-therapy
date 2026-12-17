/**
 * NFT-STUDIO-009-H5.3 — unit tests for the per-process database safety gate.
 * No database access. Proves the gate refuses everything that is not the
 * dedicated local disposable database, and never echoes credentials.
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  H53_DISPOSABLE_DATABASE_NAME,
  assertH53ProcessDatabaseEnvironment,
  assertIsolatedHomepageStudioTestDatabase,
} from "@/lib/homepage-studio/test-db-guard";

const GOOD = `postgresql://tester@127.0.0.1:5432/${H53_DISPOSABLE_DATABASE_NAME}`;

function refused(env: Record<string, string | undefined>) {
  assert.throws(() => assertH53ProcessDatabaseEnvironment(env), /Refusing/);
}

describe("H5.3 process database gate", () => {
  it("accepts only loopback + explicit port + the dedicated database", () => {
    const id = assertH53ProcessDatabaseEnvironment({
      DATABASE_URL: GOOD,
      DIRECT_URL: GOOD,
    });
    assert.deepEqual(id, {
      host: "127.0.0.1",
      port: "5432",
      database: H53_DISPOSABLE_DATABASE_NAME,
    });
  });

  it("accepts localhost", () => {
    assertH53ProcessDatabaseEnvironment({
      DATABASE_URL: GOOD.replace("127.0.0.1", "localhost"),
      DIRECT_URL: GOOD.replace("127.0.0.1", "localhost"),
    });
  });

  it("rejects missing or empty overrides (no defaulting to .env)", () => {
    refused({});
    refused({ DATABASE_URL: GOOD });
    refused({ DIRECT_URL: GOOD });
    refused({ DATABASE_URL: "", DIRECT_URL: "" });
    refused({ DATABASE_URL: "   ", DIRECT_URL: GOOD });
  });

  it("rejects Supabase and other hosted/remote hosts", () => {
    for (const host of [
      "db.dbqprchzgfhthpxngemy.supabase.co",
      "aws-0-us-east-1.pooler.supabase.com",
      "db.example.internal",
      "10.0.0.5",
      "ep-x.us-east-2.aws.neon.tech",
    ]) {
      const url = `postgresql://u:p@${host}:5432/${H53_DISPOSABLE_DATABASE_NAME}`;
      refused({ DATABASE_URL: url, DIRECT_URL: url });
    }
  });

  it("rejects production-looking names and any other database", () => {
    for (const name of ["postgres", "nft_production", "nft_h5_visual_review"]) {
      const url = `postgresql://tester@127.0.0.1:5432/${name}`;
      refused({ DATABASE_URL: url, DIRECT_URL: url });
    }
  });

  it("rejects the production project ref even on loopback", () => {
    const url = `postgresql://postgres.dbqprchzgfhthpxngemy@127.0.0.1:5432/${H53_DISPOSABLE_DATABASE_NAME}`;
    refused({ DATABASE_URL: url, DIRECT_URL: url });
  });

  it("requires an explicit port for the dedicated database", () => {
    const url = `postgresql://tester@127.0.0.1/${H53_DISPOSABLE_DATABASE_NAME}`;
    assert.throws(
      () => assertIsolatedHomepageStudioTestDatabase(url),
      /explicit port/,
    );
    refused({ DATABASE_URL: url, DIRECT_URL: url });
  });

  it("rejects DATABASE_URL and DIRECT_URL that resolve to different targets", () => {
    refused({
      DATABASE_URL: GOOD,
      DIRECT_URL: GOOD.replace(":5432", ":5433"),
    });
    refused({
      DATABASE_URL: GOOD,
      DIRECT_URL: "postgresql://tester@127.0.0.1:5432/nft_studio_009_other",
    });
  });

  it("rejects malformed URLs", () => {
    assert.throws(
      () =>
        assertH53ProcessDatabaseEnvironment({
          DATABASE_URL: "not a url",
          DIRECT_URL: "not a url",
        }),
      /not a valid PostgreSQL URL/,
    );
  });

  it("never echoes credentials in error messages", () => {
    const secret = "s3cr3t-pw-should-never-appear";
    const url = `postgresql://u:${secret}@db.example.supabase.co:5432/postgres`;
    try {
      assertH53ProcessDatabaseEnvironment({ DATABASE_URL: url, DIRECT_URL: url });
      assert.fail("expected refusal");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      assert.ok(!message.includes(secret));
      assert.ok(!message.includes("u:"));
    }
  });
});
