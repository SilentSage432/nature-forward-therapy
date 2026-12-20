/**
 * NFT-STUDIO-009-H6-I — provision the owned studio suite database.
 *
 * The database name is a source constant. This script does not accept a
 * database name argument, does not connect to production, and does not copy
 * rows from the shared baseline. Schema is dumped from the local disposable
 * baseline only after that baseline's identity gate passes.
 *
 *   node --import tsx scripts/nft-studio-009-h6i-provision.ts
 *   node --import tsx scripts/nft-studio-009-h6i-provision.ts --live
 *   node --import tsx scripts/nft-studio-009-h6i-provision.ts --baseline
 *   node --import tsx scripts/nft-studio-009-h6i-provision.ts --reseed
 *   node --import tsx scripts/nft-studio-009-h6i-provision.ts --prove-lock
 *   node --import tsx scripts/nft-studio-009-h6i-provision.ts --destroy --confirm-owned-suite
 */

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import {
  H53_DISPOSABLE_DATABASE_NAME,
  STUDIO_SUITE_ADVISORY_LOCK_KEY,
  STUDIO_SUITE_DATABASE_NAME,
  assertH53ProcessDatabaseEnvironment,
  assertStudioSuiteDatabaseEnvironment,
} from "@/lib/homepage-studio/test-db-guard";

const user = userInfo().username;
const host = "127.0.0.1";
const port = "5432";

function urlFor(database: string): string {
  return `postgresql://${encodeURIComponent(user)}@${host}:${port}/${database}`;
}

const baselineUrl = urlFor(H53_DISPOSABLE_DATABASE_NAME);
const suiteUrl = urlFor(STUDIO_SUITE_DATABASE_NAME);
const maintenanceUrl = urlFor("postgres");

const MIGRATION_FILES = [
  "prisma/migrations-manual/nft-studio-004-site-design.sql",
  "prisma/migrations-manual/nft-studio-009-h0-homepage-studio.sql",
  "prisma/migrations-manual/nft-studio-009-h56b-external-links.sql",
  "prisma/migrations-manual/nft-studio-009-h6c-button-publication-generation.sql",
] as const;

const REQUIRED_TABLES = [
  "User",
  "PractitionerProfile",
  "PracticeDetail",
  "Specialty",
  "FocusTag",
  "Insurance",
  "AuditLog",
  "SiteDesignState",
  "SiteDesignVersion",
  "HomepageStudioState",
  "HomepageStudioVersion",
  "HomepageCanonicalEpoch",
  "ExternalLink",
  "ExternalLinkPlacement",
] as const;

function psql(connectionString: string, args: string[]): string {
  return execFileSync("psql", [connectionString, "-X", "-v", "ON_ERROR_STOP=1", "-At", ...args], {
    encoding: "utf8",
  });
}

function liveIdentity(connectionString: string): { db: string; addr: string; port: string } {
  const out = psql(connectionString, [
    "-F",
    "|",
    "-c",
    "SELECT current_database(), COALESCE(inet_server_addr()::text,'unix-socket'), inet_server_port()::text",
  ]).trim();
  const [db, addr, serverPort] = out.split("|");
  return { db, addr: addr.replace(/\/\d+$/, ""), port: serverPort };
}

function assertLocalServer(identity: { db: string; addr: string; port: string }, expectedDb: string) {
  const local = identity.addr === "127.0.0.1" || identity.addr === "::1";
  if (!local || identity.port !== port || identity.db !== expectedDb) {
    throw new Error(
      `Refusing suite provisioning: server reports db=${identity.db} addr=${identity.addr} port=${identity.port}`,
    );
  }
}

function proveBaselineGate() {
  const identity = assertH53ProcessDatabaseEnvironment({
    DATABASE_URL: baselineUrl,
    DIRECT_URL: baselineUrl,
  });
  if (identity.database !== H53_DISPOSABLE_DATABASE_NAME) {
    throw new Error("Refusing suite provisioning: schema source is not the shared baseline.");
  }
  assertLocalServer(liveIdentity(baselineUrl), H53_DISPOSABLE_DATABASE_NAME);
}

function proveSuiteGate() {
  const identity = assertStudioSuiteDatabaseEnvironment({
    DATABASE_URL: suiteUrl,
    DIRECT_URL: suiteUrl,
  });
  if (identity.database !== STUDIO_SUITE_DATABASE_NAME) {
    throw new Error("Refusing suite provisioning: target is not the owned suite database.");
  }
  assertLocalServer(liveIdentity(suiteUrl), STUDIO_SUITE_DATABASE_NAME);
}

function assertMaintenanceServer() {
  assertLocalServer(liveIdentity(maintenanceUrl), "postgres");
}

function suiteExists(): boolean {
  assertMaintenanceServer();
  const found = psql(maintenanceUrl, [
    "-c",
    `SELECT datname FROM pg_database WHERE datname = '${STUDIO_SUITE_DATABASE_NAME}'`,
  ]).trim();
  return found === STUDIO_SUITE_DATABASE_NAME;
}

function createSuiteDatabase() {
  assertMaintenanceServer();
  if (suiteExists()) return;
  psql(maintenanceUrl, ["-c", `CREATE DATABASE "${STUDIO_SUITE_DATABASE_NAME}"`]);
}

function dumpBaselineSchema(): string {
  proveBaselineGate();
  const dir = mkdtempSync(path.join(tmpdir(), "nft-h6i-schema-"));
  const file = path.join(dir, "schema.sql");
  try {
    const sql = execFileSync(
      "pg_dump",
      [
        "--schema-only",
        "--no-owner",
        "--no-privileges",
        "--no-comments",
        "--dbname",
        baselineUrl,
      ],
      { encoding: "utf8" },
    );
    if (/INSERT INTO|COPY /i.test(sql)) {
      throw new Error("Refusing suite provisioning: schema dump contains row data.");
    }
    writeFileSync(file, sql);
    return file;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function applySchema(dumpFile: string) {
  const dumpDir = path.dirname(dumpFile);
  try {
    execFileSync("psql", [suiteUrl, "-X", "-v", "ON_ERROR_STOP=1", "-f", dumpFile], {
      stdio: "pipe",
    });
    for (const relative of MIGRATION_FILES) {
      execFileSync(
        "psql",
        [suiteUrl, "-X", "-v", "ON_ERROR_STOP=1", "-f", path.join(process.cwd(), relative)],
        { stdio: "pipe" },
      );
    }
  } finally {
    rmSync(dumpDir, { recursive: true, force: true });
  }
}

function verifyStructure() {
  proveSuiteGate();
  const tables = psql(suiteUrl, [
    "-c",
    `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1`,
  ])
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const missing = REQUIRED_TABLES.filter((table) => !tables.includes(table));
  if (missing.length > 0) {
    throw new Error(`Refusing suite provisioning: schema is missing ${missing.join(", ")}. Nothing was seeded.`);
  }
  const column = psql(suiteUrl, [
    "-F",
    "|",
    "-c",
    `SELECT data_type || '|' || is_nullable || '|' || COALESCE(column_default, '')
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'HomepageStudioState'
       AND column_name = 'buttonPublicationGeneration'`,
  ]).trim();
  if (!column.startsWith("integer|NO|")) {
    throw new Error(
      "Refusing suite provisioning: buttonPublicationGeneration is missing or incompatible. Nothing was seeded.",
    );
  }
  const check = psql(suiteUrl, [
    "-c",
    `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'HomepageStudioState_buttonPublicationGeneration_nonnegative'`,
  ]).trim();
  if (!check.includes(">=") || !check.includes("0")) {
    throw new Error(
      "Refusing suite provisioning: generation check constraint is missing or incompatible. Nothing was seeded.",
    );
  }
  console.log(`[h6i-suite] schema OK tables=${REQUIRED_TABLES.length} generation=${column.split("|")[0]}`);
}

async function seedFixtures() {
  proveSuiteGate();
  process.env.DATABASE_URL = suiteUrl;
  process.env.DIRECT_URL = suiteUrl;
  const { PrismaClient } = await import("@prisma/client");
  const { hash } = await import("bcryptjs");
  const { cloneCanonicalSiteDesign } = await import("@/lib/site-design/defaults");
  const { FALLBACK_CONTENT } = await import("@/lib/types");
  const curatedPayment = FALLBACK_CONTENT.practice.paymentMethods[0];
  const curatedInsurance = FALLBACK_CONTENT.practice.insurances[0];
  const prisma = new PrismaClient({ datasourceUrl: suiteUrl });
  try {
    const passwordHash = await hash("h6i-suite-fixture", 8);
    await prisma.user.upsert({
      where: { email: "h6i-fixture@example.test" },
      update: {},
      create: {
        id: "h6i-fixture-user",
        email: "h6i-fixture@example.test",
        name: "Synthetic Fixture",
        passwordHash,
        role: "EDITOR",
        mustChangePassword: false,
      },
    });
    await prisma.practitionerProfile.upsert({
      where: { id: "h6i-profile" },
      update: {},
      create: {
        id: "h6i-profile",
        name: "Synthetic Practitioner",
        credentials: "TEST",
        location: "Synthetic City",
        tagline: "Synthetic fixture tagline",
        bio: "Synthetic fixture biography",
        bioHighlight: "Synthetic highlight",
        headshotPath: "/images/synthetic-headshot.webp",
        headwayUrl: "https://example.com/h6i-headway",
        psychologyTodayUrl: "https://example.com/h6i-psychology-today",
        heroBackgroundUrl: "/images/synthetic-hero.webp",
        aboutImageUrl: "https://example.com/h6i-about",
        specialtiesImageUrl: "https://example.com/h6i-specialties",
        contactImageUrl: "https://example.com/h6i-contact",
      },
    });
    const practice = await prisma.practiceDetail.findFirst({ orderBy: { createdAt: "asc" } });
    const practiceData = {
      expertise: ["Synthetic expertise"],
      paymentMethods: [curatedPayment],
      therapyTypes: ["Synthetic therapy"],
      processSteps: [{ title: "Synthetic step", description: "Fixture only" }],
    };
    if (!practice) {
      await prisma.practiceDetail.create({ data: { id: "h6i-practice", ...practiceData } });
    } else {
      await prisma.practiceDetail.update({ where: { id: practice.id }, data: practiceData });
    }
    if ((await prisma.specialty.count()) === 0) {
      await prisma.specialty.create({
        data: {
          id: "h6i-specialty-a",
          title: "Synthetic specialty A",
          icon: "leaf",
          description: "Synthetic fixture",
          sortOrder: 0,
        },
      });
    }
    if ((await prisma.focusTag.count()) === 0) {
      await prisma.focusTag.create({
        data: { id: "h6i-focus-a", label: "Synthetic focus A", sortOrder: 0 },
      });
    }
    await prisma.insurance.deleteMany();
    await prisma.insurance.create({
      data: { id: "h6i-insurance-a", name: curatedInsurance, sortOrder: 0 },
    });
    const design = cloneCanonicalSiteDesign();
    const existingDesign = await prisma.siteDesignState.findUnique({ where: { key: "default" } });
    if (!existingDesign) {
      await prisma.siteDesignState.create({
        data: {
          id: "h6i-site-design",
          key: "default",
          draftJson: design,
          publishedJson: design,
          draftRevision: 0,
          publishedRevision: 0,
        },
      });
    }
    await prisma.$executeRaw`
      INSERT INTO public."HomepageCanonicalEpoch" ("id", "key", "epoch", "updatedAt")
      SELECT 'h6i-epoch', 'default', 0, TIMESTAMP '2026-01-01 00:00:00'
      WHERE NOT EXISTS (SELECT 1 FROM public."HomepageCanonicalEpoch" WHERE key = 'default')
    `;
    console.log("[h6i-suite] synthetic fixtures present");
  } finally {
    await prisma.$disconnect();
  }
}

function printFingerprint(connectionString: string, label: string) {
  const sql = `
    SELECT line FROM (
      SELECT 1 AS n, 'database=' || current_database() AS line
      UNION ALL SELECT 2, 'epoch=' || COALESCE((SELECT epoch::text || '|' || "updatedAt"::text FROM "HomepageCanonicalEpoch" WHERE key = 'default'), 'missing')
      UNION ALL SELECT 3, 'studio=' || (SELECT count(*)::text FROM "HomepageStudioState")
      UNION ALL SELECT 4, 'links=' || (SELECT count(*)::text FROM "ExternalLink")
      UNION ALL SELECT 5, 'placements=' || (SELECT count(*)::text FROM "ExternalLinkPlacement")
      UNION ALL SELECT 6, 'profile=' || (SELECT md5(COALESCE(string_agg(id || ':' || "updatedAt"::text || ':' || md5("headwayUrl" || '|' || "psychologyTodayUrl" || '|' || tagline), ',' ORDER BY id), '')) FROM "PractitionerProfile")
      UNION ALL SELECT 7, 'design=' || (SELECT md5(COALESCE(string_agg(id || ':' || "updatedAt"::text || ':' || "draftRevision"::text || ':' || "publishedRevision"::text || ':' || md5("draftJson"::text || "publishedJson"::text), ',' ORDER BY id), '')) FROM "SiteDesignState")
      UNION ALL SELECT 8, 'specialties=' || (SELECT COALESCE(string_agg(id || ':' || title, ',' ORDER BY "sortOrder", id), '') FROM "Specialty")
      UNION ALL SELECT 9, 'focus=' || (SELECT COALESCE(string_agg(id || ':' || label, ',' ORDER BY "sortOrder", id), '') FROM "FocusTag")
      UNION ALL SELECT 10, 'insurance=' || (SELECT count(*)::text || '|' || md5(COALESCE(string_agg(id || ':' || name, ',' ORDER BY "sortOrder", id), '')) FROM "Insurance")
      UNION ALL SELECT 11, 'audits=' || (SELECT count(*)::text FROM "AuditLog")
      UNION ALL SELECT 12, 'users=' || (SELECT COALESCE(string_agg(email || '|' || "updatedAt"::text, ',' ORDER BY email), '') FROM "User")
    ) lines ORDER BY n
  `;
  console.log(`[h6i-suite] fingerprint ${label}`);
  process.stdout.write(psql(connectionString, ["-c", sql]));
}

async function proveLock() {
  proveSuiteGate();
  const { PrismaClient } = await import("@prisma/client");
  const lockUrl = `${suiteUrl}?connection_limit=1`;
  const first = new PrismaClient({ datasourceUrl: lockUrl });
  const second = new PrismaClient({ datasourceUrl: lockUrl });
  const lockSql = `SELECT pg_try_advisory_lock(${STUDIO_SUITE_ADVISORY_LOCK_KEY}::bigint) AS locked`;
  const unlockSql = `SELECT pg_advisory_unlock(${STUDIO_SUITE_ADVISORY_LOCK_KEY}::bigint)`;
  try {
    const held = await first.$queryRawUnsafe<Array<{ locked: boolean }>>(lockSql);
    const blocked = await second.$queryRawUnsafe<Array<{ locked: boolean }>>(lockSql);
    await first.$queryRawUnsafe(unlockSql);
    const after = await second.$queryRawUnsafe<Array<{ locked: boolean }>>(lockSql);
    await second.$queryRawUnsafe(unlockSql);
    if (!held[0]?.locked || blocked[0]?.locked || !after[0]?.locked) {
      throw new Error("Refusing suite provisioning: advisory lock did not isolate two sessions.");
    }
    console.log("[h6i-suite] lock OK second session blocked until release");
  } finally {
    await first.$disconnect();
    await second.$disconnect();
  }
}

function destroySuite() {
  if (!process.argv.includes("--confirm-owned-suite")) {
    throw new Error("Refusing to drop a database without --confirm-owned-suite.");
  }
  assertMaintenanceServer();
  if (!suiteExists()) {
    throw new Error("Refusing to drop a database: the owned suite database is not present.");
  }
  psql(maintenanceUrl, [
    "-c",
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${STUDIO_SUITE_DATABASE_NAME}' AND pid <> pg_backend_pid()`,
  ]);
  psql(maintenanceUrl, ["-c", `DROP DATABASE "${STUDIO_SUITE_DATABASE_NAME}"`]);
  console.log(`[h6i-suite] dropped ${STUDIO_SUITE_DATABASE_NAME}`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--destroy")) {
    destroySuite();
    return;
  }
  if (argv.includes("--baseline")) {
    proveBaselineGate();
    printFingerprint(baselineUrl, "shared-baseline");
    return;
  }
  if (!suiteExists()) {
    if (argv.includes("--live") || argv.includes("--prove-lock")) {
      throw new Error(`Owned suite database ${STUDIO_SUITE_DATABASE_NAME} does not exist. Provision it first.`);
    }
    proveBaselineGate();
    createSuiteDatabase();
    const dump = dumpBaselineSchema();
    applySchema(dump);
  } else if (!argv.includes("--live") && !argv.includes("--prove-lock") && !argv.includes("--reseed")) {
    console.log(`[h6i-suite] database ${STUDIO_SUITE_DATABASE_NAME} already exists`);
  }
  verifyStructure();
  if (argv.includes("--reseed") || (!argv.includes("--live") && !argv.includes("--prove-lock"))) {
    await seedFixtures();
  }
  if (argv.includes("--prove-lock")) await proveLock();
  printFingerprint(suiteUrl, "owned-suite");
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "unknown error";
  console.error(`[h6i-suite] REFUSED: ${message}`);
  process.exit(1);
});
