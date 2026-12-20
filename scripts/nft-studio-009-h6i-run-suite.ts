/**
 * NFT-STUDIO-009-H6-I — run the destructive Studio database suite
 * against the owned suite database only.
 *
 * Inherited DATABASE_URL, DIRECT_URL, and HOMEPAGE_STUDIO_TEST_DATABASE_URL
 * values are replaced. The shared baseline is never passed to the tests.
 * A second run fails while this process holds the suite advisory lock.
 */

import { spawn } from "node:child_process";
import { userInfo } from "node:os";
import { PrismaClient } from "@prisma/client";
import {
  STUDIO_SUITE_ADVISORY_LOCK_KEY,
  STUDIO_SUITE_DATABASE_NAME,
  assertStudioSuiteDatabaseEnvironment,
} from "@/lib/homepage-studio/test-db-guard";

const suiteUrl = `postgresql://${encodeURIComponent(userInfo().username)}@127.0.0.1:5432/${STUDIO_SUITE_DATABASE_NAME}`;

const FILES = [
  "lib/homepage-studio/canonical-epoch.integration.test.ts",
  "lib/homepage-studio/service.integration.test.ts",
  "lib/site-design/service.integration.test.ts",
  "lib/homepage-studio/h53.postgres.integration.test.ts",
  "lib/homepage-studio/h54.postgres.integration.test.ts",
  "lib/insurance-preservation.postgres.integration.test.ts",
  "lib/external-links.postgres.integration.test.ts",
  "lib/homepage-studio/upgrade-draft.postgres.integration.test.ts",
  "lib/homepage-studio/versioned-draft.postgres.integration.test.ts",
  "lib/homepage-studio/canvas-version.postgres.integration.test.ts",
  "lib/homepage-studio/custom-buttons.postgres.integration.test.ts",
  "lib/homepage-studio/placement-edits.postgres.integration.test.ts",
  "lib/homepage-studio/button-publication-generation.postgres.integration.test.ts",
  "lib/homepage-studio/buttons-publication-writer.postgres.integration.test.ts",
  "lib/homepage-studio/published-buttons.postgres.integration.test.ts",
  "lib/homepage-studio/buttons-publication.postgres.integration.test.ts",
  "lib/homepage-studio/buttons-commit.postgres.integration.test.ts",
  "lib/homepage-studio/published-button-recovery.postgres.integration.test.ts",
  "lib/cms-checkpoint-compatibility.postgres.integration.test.ts",
];

async function main() {
  const identity = assertStudioSuiteDatabaseEnvironment({
    DATABASE_URL: suiteUrl,
    DIRECT_URL: suiteUrl,
  });
  console.log(
    `[h6i-suite] run target host=${identity.host} port=${identity.port} database=${identity.database}`,
  );

  const lock = new PrismaClient({ datasourceUrl: `${suiteUrl}?connection_limit=1` });
  const locked = await lock.$queryRawUnsafe<Array<{ locked: boolean }>>(
    `SELECT pg_try_advisory_lock(${STUDIO_SUITE_ADVISORY_LOCK_KEY}::bigint) AS locked`,
  );
  if (!locked[0]?.locked) {
    await lock.$disconnect();
    throw new Error("Another studio suite process holds the owned database lock.");
  }

  const env = { ...process.env };
  for (const key of ["PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD", "SITE_DESIGN_TEST_DATABASE_URL"]) {
    delete env[key];
  }
  env.DATABASE_URL = suiteUrl;
  env.DIRECT_URL = suiteUrl;
  env.HOMEPAGE_STUDIO_TEST_DATABASE_URL = suiteUrl;
  delete env.HOMEPAGE_STUDIO_PUBLISH;
  delete env.HOMEPAGE_STUDIO_BUTTONS_PUBLISH;
  delete env.HOMEPAGE_CANONICAL_EPOCH_WRITES;

  const child = spawn(
    process.execPath,
    ["--import", "tsx", "--test", "--test-concurrency=1", ...FILES],
    { env, stdio: "inherit" },
  );

  const code = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (exitCode) => resolve(exitCode ?? 1));
  });
  await lock.$queryRawUnsafe(
    `SELECT pg_advisory_unlock(${STUDIO_SUITE_ADVISORY_LOCK_KEY}::bigint)`,
  );
  await lock.$disconnect();
  process.exit(code);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "unknown error";
  console.error(`[h6i-suite] REFUSED: ${message}`);
  process.exit(1);
});
