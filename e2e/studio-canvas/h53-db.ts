/**
 * NFT-STUDIO-009-H5.3 — guarded SQL probe for browser specs.
 *
 * Talks ONLY to the disposable local database `nft_h53_integration_test`.
 * The gate runs at import time: a URL that is not the dedicated loopback
 * database (explicit port) makes every spec that imports this file throw
 * before any query. Credentials are never printed.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { assertH53ProcessDatabaseEnvironment } from "../../lib/homepage-studio/test-db-guard";

const run = promisify(execFile);

export const H53_URL = process.env.STUDIO_CANVAS_H53_DB_URL?.trim() ?? "";
export const h53DbEnabled = H53_URL.length > 0;

/** What the server under test was started with (operator-declared). */
export const H53_EPOCH_WRITES_ON =
  process.env.STUDIO_CANVAS_H53_EPOCH_WRITES === "1";

if (h53DbEnabled) {
  assertH53ProcessDatabaseEnvironment({
    DATABASE_URL: H53_URL,
    DIRECT_URL: H53_URL,
  });
}

/** Run SQL, return rows as arrays of strings (tab separated, no headers). */
export async function h53Sql(sql: string): Promise<string[][]> {
  if (!h53DbEnabled) throw new Error("STUDIO_CANVAS_H53_DB_URL is not set.");
  const { stdout } = await run(
    "psql",
    [H53_URL, "-X", "-At", "-F", "\t", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { maxBuffer: 32 * 1024 * 1024 },
  );
  return stdout
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.split("\t"));
}

export async function h53Scalar(sql: string): Promise<string> {
  const rows = await h53Sql(sql);
  return rows[0]?.[0] ?? "";
}

export async function h53Epoch(): Promise<number> {
  return Number(
    await h53Scalar(
      `SELECT "epoch" FROM "HomepageCanonicalEpoch" WHERE "key"='default'`,
    ),
  );
}

export async function h53AuditCount(action: string): Promise<number> {
  return Number(
    await h53Scalar(`SELECT count(*) FROM "AuditLog" WHERE "action"='${action}'`),
  );
}

/** Stable digest of everything the public website is built from. */
export async function h53LiveDigest(): Promise<string> {
  return h53Scalar(`
    SELECT md5(concat_ws('|',
      (SELECT coalesce(md5(string_agg(t::text, ',' ORDER BY "id")),'-') FROM "PractitionerProfile" t),
      (SELECT coalesce(md5(string_agg(t::text, ',' ORDER BY "id")),'-') FROM "PracticeDetail" t),
      (SELECT coalesce(md5(string_agg(t::text, ',' ORDER BY "id")),'-') FROM "Specialty" t),
      (SELECT coalesce(md5(string_agg(t::text, ',' ORDER BY "id")),'-') FROM "FocusTag" t),
      (SELECT coalesce(md5(string_agg(t::text, ',' ORDER BY "id")),'-') FROM "Insurance" t),
      (SELECT coalesce(md5(string_agg(t::text, ',' ORDER BY "id")),'-') FROM "SiteDesignState" t),
      (SELECT count(*) FROM "SiteDesignVersion")
    ))`);
}
