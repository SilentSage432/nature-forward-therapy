/**
 * Isolation guard for Homepage Studio PostgreSQL integration tests.
 * Accepts disposable loopback DBs named nft_studio_009_* or nft_studio_004a_*.
 */

import {
  fingerprintDatabaseUrl,
  type IsolatedDatabaseIdentity,
} from "@/lib/site-design/test-db-guard";

const BLOCKED_HOST_FRAGMENTS = [
  "supabase.com",
  "supabase.co",
  "pooler.supabase",
  "amazonaws.com",
  "neon.tech",
  "railway.app",
  "render.com",
];

export function assertIsolatedHomepageStudioTestDatabase(
  rawUrl: string | undefined | null,
): IsolatedDatabaseIdentity {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error(
      "HOMEPAGE_STUDIO_TEST_DATABASE_URL (or SITE_DESIGN_TEST_DATABASE_URL) is required for Homepage Studio DB integration tests.",
    );
  }

  let identity: IsolatedDatabaseIdentity;
  try {
    identity = fingerprintDatabaseUrl(rawUrl);
  } catch {
    throw new Error(
      "Homepage Studio test database URL is not a valid PostgreSQL URL.",
    );
  }

  const host = identity.host.toLowerCase();
  const isLoopback =
    host === "127.0.0.1" || host === "localhost" || host === "::1";

  if (!isLoopback) {
    throw new Error(
      `Refusing Homepage Studio DB tests: host "${identity.host}" is not loopback.`,
    );
  }

  for (const fragment of BLOCKED_HOST_FRAGMENTS) {
    if (host.includes(fragment)) {
      throw new Error(
        `Refusing Homepage Studio DB tests: hosted provider fragment (${fragment}).`,
      );
    }
  }

  if (
    identity.database.toLowerCase().includes("dbqprchzgfhthpxngemy") ||
    identity.user.toLowerCase().includes("dbqprchzgfhthpxngemy")
  ) {
    throw new Error(
      "Refusing Homepage Studio DB tests: production Supabase project ref.",
    );
  }

  const isH53 = identity.database === H53_DISPOSABLE_DATABASE_NAME;
  if (
    !isH53 &&
    !/^nft_studio_009_/i.test(identity.database) &&
    !/^nft_studio_004a_/i.test(identity.database)
  ) {
    throw new Error(
      `Refusing Homepage Studio DB tests: database "${identity.database}" must be nft_studio_009_*, nft_studio_004a_* or ${H53_DISPOSABLE_DATABASE_NAME}.`,
    );
  }

  // H5.3: the dedicated database additionally requires an explicit local port.
  if (isH53 && !hasExplicitPort(rawUrl)) {
    throw new Error(
      `Refusing Homepage Studio DB tests: ${H53_DISPOSABLE_DATABASE_NAME} requires an explicit port in the URL.`,
    );
  }

  return identity;
}

/** Dedicated disposable database for NFT-STUDIO-009-H5.3 (local only). */
export const H53_DISPOSABLE_DATABASE_NAME = "nft_h53_integration_test";

function hasExplicitPort(rawUrl: string): boolean {
  try {
    const trimmed = rawUrl.trim().replace(/^["']|["']$/g, "");
    return (
      new URL(trimmed.replace(/^postgres(ql)?:/i, "http:")).port.length > 0
    );
  } catch {
    return false;
  }
}

export type H53ProcessDatabaseIdentity = {
  host: string;
  port: string;
  database: string;
};

/**
 * H5.3 per-process gate. Resolves the EFFECTIVE `DATABASE_URL` and
 * `DIRECT_URL` of the process (never `.env` files) and proves both:
 *  - are present (missing overrides are rejected, not defaulted),
 *  - target a loopback host with an explicit port,
 *  - name exactly `nft_h53_integration_test`,
 *  - and resolve to the SAME target.
 * Returns a credential-free identity; error messages never echo the URL.
 */
export function assertH53ProcessDatabaseEnvironment(
  env: Record<string, string | undefined>,
): H53ProcessDatabaseIdentity {
  const database = env.DATABASE_URL?.trim();
  const direct = env.DIRECT_URL?.trim();
  if (!database || !direct) {
    throw new Error(
      "Refusing H5.3 DB operation: DATABASE_URL and DIRECT_URL must both be explicitly overridden for this process.",
    );
  }

  const a = assertIsolatedHomepageStudioTestDatabase(database);
  const b = assertIsolatedHomepageStudioTestDatabase(direct);
  for (const identity of [a, b]) {
    if (identity.database !== H53_DISPOSABLE_DATABASE_NAME) {
      throw new Error(
        `Refusing H5.3 DB operation: database must be exactly ${H53_DISPOSABLE_DATABASE_NAME}.`,
      );
    }
  }
  if (a.host !== b.host || a.port !== b.port || a.database !== b.database) {
    throw new Error(
      "Refusing H5.3 DB operation: DATABASE_URL and DIRECT_URL resolve to different targets.",
    );
  }
  return { host: a.host, port: a.port, database: a.database };
}

/**
 * Owned database for destructive Homepage Studio suites (NFT-STUDIO-009-H6-I).
 * This name is allowlisted in source. Localhost alone does not qualify.
 * The shared baseline `nft_h53_integration_test` is intentionally absent.
 */
export const STUDIO_SUITE_DATABASE_NAME = "nft_studio_009_h6i_suite";

export const OWNED_STUDIO_SUITE_DATABASES = [STUDIO_SUITE_DATABASE_NAME] as const;

/** Session lock so two destructive suite processes cannot share this database. */
export const STUDIO_SUITE_ADVISORY_LOCK_KEY = 909_006_009;

export type StudioDatabaseClass = "unset" | "baseline" | "suite";

function refuseSuite(message: string): never {
  throw new Error(message);
}

/**
 * Classifies one URL for the destructive suite.
 * An empty URL is unset. The shared baseline is recognized and is not a suite.
 * Every other target throws. The message never includes credentials.
 */
export function classifyStudioDatabaseUrl(rawUrl: string | undefined | null): StudioDatabaseClass {
  if (!rawUrl || !rawUrl.trim()) return "unset";
  let identity: IsolatedDatabaseIdentity;
  try {
    identity = assertIsolatedHomepageStudioTestDatabase(rawUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid database URL";
    refuseSuite(`Refusing studio suite: ${message}`);
  }
  if (!hasExplicitPort(rawUrl)) {
    refuseSuite("Refusing studio suite: the database URL must include an explicit port.");
  }
  if (identity.database === H53_DISPOSABLE_DATABASE_NAME) return "baseline";
  if ((OWNED_STUDIO_SUITE_DATABASES as readonly string[]).includes(identity.database)) {
    return "suite";
  }
  refuseSuite(
    `Refusing studio suite: database "${identity.database}" is not an allowlisted owned suite database.`,
  );
}

/**
 * Process gate for the owned destructive suite. Both URLs must name that
 * database on the same loopback host and explicit port. The shared baseline
 * is refused. There is no environment flag that bypasses this check.
 */
export function assertStudioSuiteDatabaseEnvironment(
  env: Record<string, string | undefined>,
): H53ProcessDatabaseIdentity {
  const database = env.DATABASE_URL?.trim();
  const direct = env.DIRECT_URL?.trim();
  if (!database || !direct) {
    refuseSuite(
      "Refusing studio suite: DATABASE_URL and DIRECT_URL must both be explicitly overridden for this process.",
    );
  }
  const left = classifyStudioDatabaseUrl(database);
  const right = classifyStudioDatabaseUrl(direct);
  if (left === "baseline" || right === "baseline") {
    refuseSuite(
      `Refusing studio suite: ${H53_DISPOSABLE_DATABASE_NAME} is the shared baseline and is not the owned suite database.`,
    );
  }
  if (left !== "suite" || right !== "suite") {
    refuseSuite("Refusing studio suite: both URLs must name the owned suite database.");
  }
  const a = fingerprintDatabaseUrl(database);
  const b = fingerprintDatabaseUrl(direct);
  if (a.host !== b.host || a.port !== b.port || a.database !== b.database) {
    refuseSuite("Refusing studio suite: DATABASE_URL and DIRECT_URL resolve to different targets.");
  }
  return { host: a.host, port: a.port, database: a.database };
}

/**
 * Fail closed before a DELETE, TRUNCATE, or fixture replacement.
 * Callers that only want to skip the shared baseline must classify first.
 */
export function guardOwnedSuiteMutation(
  env: Record<string, string | undefined>,
): H53ProcessDatabaseIdentity {
  return assertStudioSuiteDatabaseEnvironment(env);
}
